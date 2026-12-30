import net from 'node:net';
import { recordCommand } from '../command-trace.js';

const IAC = 255;
const DONT = 254;
const DO = 253;
const WONT = 252;
const WILL = 251;
const SB = 250;
const SE = 240;

function stripAnsiAndControl(input: string): string {
  // Remove ANSI escape sequences and carriage return backspaces
  return input
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
    .replace(/\r/g, '');
}

const lastLine = (text: string): string => text.slice(text.lastIndexOf('\n') + 1).trim();

/** The OLT rejected the credentials. Retrying unchanged gets the account (or our IP) locked. */
export class TelnetAuthError extends Error {
  override readonly name = 'TelnetAuthError';
}

export interface TelnetClientOptions {
  host: string;
  port?: number;
  connectTimeoutMs?: number;
}

export class TelnetClient {
  private socket: net.Socket | null = null;
  private buffer = '';
  private closed = false;
  private prompt = '';
  private readonly host: string;
  private readonly port: number;
  private readonly connectTimeoutMs: number;
  private waiters: Array<() => void> = [];

  constructor(options: TelnetClientOptions) {
    this.host = options.host;
    this.port = options.port ?? 23;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 10000;
  }

  async connect(): Promise<void> {
    if (this.socket) return;

    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      this.socket = socket;

      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`Telnet connection timeout to ${this.host}:${this.port}`));
      }, this.connectTimeoutMs);

      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });

      socket.once('error', (err) => {
        clearTimeout(timer);
        this.closed = true;
        reject(err);
      });

      socket.on('close', () => {
        this.closed = true;
        this.notifyWaiters();
      });

      socket.on('data', (chunk: Buffer) => {
        const text = this.processTelnetBytes(chunk);
        if (text.length > 0) {
          this.buffer += stripAnsiAndControl(text);
          this.notifyWaiters();
        }
      });
    });
  }

  private notifyWaiters(): void {
    const current = this.waiters;
    this.waiters = [];
    for (const notify of current) notify();
  }

  private processTelnetBytes(chunk: Buffer): string {
    const out: number[] = [];
    let i = 0;

    while (i < chunk.length) {
      const byte = chunk[i];
      if (byte === IAC && i + 1 < chunk.length) {
        const cmd = chunk[i + 1];
        if (cmd === WILL || cmd === WONT || cmd === DO || cmd === DONT) {
          const opt = chunk[i + 2];
          if (opt !== undefined && this.socket && !this.closed) {
            if (cmd === DO) {
              this.socket.write(Buffer.from([IAC, WONT, opt]));
            } else if (cmd === WILL) {
              this.socket.write(Buffer.from([IAC, DONT, opt]));
            }
          }
          i += 3;
          continue;
        }
        if (cmd === SB) {
          const seIndex = chunk.indexOf(SE, i + 2);
          i = seIndex !== -1 ? seIndex + 1 : chunk.length;
          continue;
        }
        i += 2;
        continue;
      }
      if (byte !== 0) {
        out.push(byte);
      }
      i += 1;
    }

    return Buffer.from(out).toString('utf8');
  }

  async waitForPattern(pattern: RegExp, timeoutMs = 10000): Promise<string> {
    const deadline = Date.now() + timeoutMs;

    while (true) {
      if (pattern.test(this.buffer)) {
        const snapshot = this.buffer;
        this.buffer = '';
        return snapshot;
      }
      if (this.closed) {
        throw new Error(`Telnet connection closed while waiting for ${pattern}`);
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Telnet timeout waiting for ${pattern}. Buffer tail: "${this.buffer.slice(-160)}"`);
      }

      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== onData);
          resolve();
        }, Math.min(remaining, 250));

        const onData = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiters.push(onData);
      });
    }
  }

  writeLine(line: string): void {
    if (!this.socket || this.closed) {
      throw new Error('Telnet socket is not connected');
    }
    this.socket.write(`${line}\r\n`);
  }

  async login(username: string, password: string, enablePassword?: string | null): Promise<void> {
    recordCommand('(login Telnet, username dan password tidak dicatat)');
    await this.waitForPattern(/(?:username|user name|login)\s*:\s*$/im, 10000);
    this.writeLine(username);

    const afterUser = await this.waitForPattern(
      /(?:(?:password|user password)\s*:\s*$|same name is full[^\n]*(?:username|login)\s*:\s*$|(?:username|user name|login)\s*:\s*$)/im,
      10000
    );
    if (/same name is full/i.test(afterUser)) {
      throw new Error(
        'Sesi Telnet OLT penuh untuk username ini (tutup sesi Telnet lain yang memakai username sama atau kurangi sesi paralel)'
      );
    }
    if (!/(?:password|user password)\s*:/i.test(afterUser)) {
      throw new TelnetAuthError('Username Telnet ditolak oleh OLT');
    }

    this.writeLine(password);

    const postLogin = await this.waitForPattern(/(?:[>#]\s*$|password|login failed|invalid|locked|upper limit)/im, 10000);
    // Huawei: "Reenter times have reached the upper limit." The credentials are fine.
    if (/upper limit/i.test(postLogin)) {
      throw new Error(
        'Akun Telnet ini sedang dipakai sesi lain dan OLT membatasi jumlah sesi per akun. Tutup sesi tersebut atau pakai akun khusus untuk NMS.'
      );
    }
    if (/locked/i.test(postLogin)) {
      throw new TelnetAuthError('Akun Telnet sedang dikunci oleh OLT');
    }
    if (/(?:login failed|invalid|incorrect)/i.test(postLogin)) {
      throw new TelnetAuthError('Telnet authentication failed');
    }

    this.prompt = lastLine(postLogin);
    if (/enable/i.test(postLogin) || />\s*$/.test(postLogin.trim())) {
      this.record('enable');
      this.writeLine('enable');
      const afterEnable = await this.waitForPattern(/(?:password\s*:|[>#]\s*$)/im, 8000);
      if (/password\s*:/i.test(afterEnable)) {
        if (!enablePassword) {
          throw new Error('Telnet enable password required but not configured');
        }
        this.writeLine(enablePassword);
        this.prompt = lastLine(await this.waitForPattern(/#\s*$/m, 8000));
      } else {
        this.prompt = lastLine(afterEnable);
      }
    }
  }

  /** Records a command behind the prompt it was typed at, as it would look in a terminal. */
  private record(command: string): void {
    recordCommand(this.prompt ? `${this.prompt} ${command}` : command);
    // Unknown until the OLT answers; a timed-out command must not leave an old prompt behind.
    this.prompt = '';
  }

  async exec(command: string, timeoutMs = 15000): Promise<string> {
    if (!this.socket || this.closed) {
      throw new Error('Telnet socket is not connected');
    }

    this.buffer = '';
    this.record(command);
    this.writeLine(command);

    const chunks: string[] = [];
    const deadline = Date.now() + timeoutMs;
    const moreRegex = /--More--|----\s*More(?:\s*\([^)]*\))?\s*----/i;
    const huaweiCrRegex = /\{\s*<cr>[^}]*\}\s*:/i;
    const promptOrMoreRegex =
      /(?:--More--|----\s*More(?:\s*\([^)]*\))?\s*----|\{\s*<cr>[^}]*\}\s*:|^\S[^\r\n]{0,60}[>#]\s*$)/im;

    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Telnet command "${command}" timed out`);
      }

      const segment = await this.waitForPattern(promptOrMoreRegex, remaining);
      const isMore = moreRegex.test(segment);
      const isHuaweiCr = !isMore && huaweiCrRegex.test(segment);

      const cleaned = segment
        .replace(/--More--\s*/gi, '')
        .replace(/----\s*More(?:\s*\([^)]*\))?\s*----\s*/gi, '')
        .replace(/\{\s*<cr>[^}]*\}\s*:\s*/gi, '');
      chunks.push(cleaned);

      if (isMore) {
        this.socket.write(' ');
        continue;
      }
      if (isHuaweiCr) {
        this.socket.write('\r\n');
        continue;
      }
      break;
    }

    const full = chunks.join('');
    const lines = full.split('\n');
    this.prompt = lastLine(full);
    // Drop echoed command on first line and trailing prompt line
    if (lines.length > 0 && lines[0]?.includes(command.slice(0, 20))) {
      lines.shift();
    }
    if (lines.length > 0 && /^\S[^\r\n]{0,60}[>#]\s*$/.test(lines[lines.length - 1] ?? '')) {
      lines.pop();
    }
    return lines.join('\n').trim();
  }

  /** The CLI prompt after the last command; shows which mode the session is in. */
  get lastPrompt(): string {
    return this.prompt;
  }

  /**
   * Runs a command that asks for confirmation and answers yes once. Unlike exec(), it only accepts
   * output that follows the command's own echo, so a late earlier prompt is not taken for success.
   */
  async execConfirmed(command: string, timeoutMs = 15000): Promise<string> {
    const echo = command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const question = /(\[yes\/no\]|\(yes\/no\)|\(y\/n\)|\[y\/n\])[^\n]*$/i;
    const prompt = /^\S[^\r\n]{0,60}[>#]\s*$/m;

    this.buffer = '';
    this.record(command);
    this.writeLine(command);
    const first = await this.waitForPattern(
      new RegExp(`${echo}[\\s\\S]*(?:${question.source}|\\n\\S[^\\r\\n]{0,60}[>#]\\s*$)`, 'i'),
      timeoutMs
    );
    const asked = question.exec(first);
    if (!asked) return first;
    const answer = /yes/i.test(asked[1]!) ? 'yes' : 'y';
    recordCommand(`${lastLine(first)} ${answer}`);
    this.writeLine(answer);
    return first + (await this.waitForPattern(prompt, timeoutMs));
  }

  close(): void {
    const sock = this.socket;
    if (sock) {
      this.socket = null;
      const wasClosed = this.closed;
      this.closed = true;
      try {
        if (!wasClosed) {
          this.record('quit');
          sock.write('quit\r\n');
          sock.end();
        }
      } catch {
        // Ignore close errors
      }
      const forceTimer = setTimeout(() => {
        try {
          sock.destroy();
        } catch {
          // Ignore destroy errors
        }
      }, 300);
      forceTimer.unref();
    }
  }
}
