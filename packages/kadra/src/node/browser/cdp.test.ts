import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CdpConnection, CdpError, NoResult, PipeTransport, type CdpTransport } from './cdp.ts';

/** Plays Chrome: records what kadra sends and answers by hand. */
class FakeChrome implements CdpTransport {
  sent: { id: number; method: string; params: unknown; sessionId?: string | undefined }[] = [];
  closedByClient = false;
  #onMessage: (message: string) => void = () => undefined;
  #onClose: (error?: Error) => void = () => undefined;

  send(message: string): void {
    const parsed = z
      .object({
        id: z.number(),
        method: z.string(),
        params: z.unknown(),
        sessionId: z.string().optional(),
      })
      .parse(JSON.parse(message));
    this.sent.push(parsed);
  }

  listen(onMessage: (message: string) => void, onClose: (error?: Error) => void): void {
    this.#onMessage = onMessage;
    this.#onClose = onClose;
  }

  close(): void {
    this.closedByClient = true;
  }

  reply(message: object | string): void {
    this.#onMessage(typeof message === 'string' ? message : JSON.stringify(message));
  }

  hangUp(error?: Error): void {
    this.#onClose(error);
  }
}

const Version = z.object({ product: z.string() });

describe('CdpConnection', () => {
  it('matches answers to commands by id and checks them', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const first = cdp.send('Browser.getVersion', {}, Version);
    const second = cdp.send('Page.enable', {}, NoResult, { sessionId: 'S1' });
    expect(chrome.sent).toEqual([
      { id: 1, method: 'Browser.getVersion', params: {} },
      { id: 2, method: 'Page.enable', params: {}, sessionId: 'S1' },
    ]);
    chrome.reply({ id: 2, sessionId: 'S1', result: {} });
    chrome.reply({ id: 1, result: { product: 'HeadlessChrome/159.0.8154.107', extra: 1 } });
    await expect(first).resolves.toEqual({ product: 'HeadlessChrome/159.0.8154.107' });
    await expect(second).resolves.toEqual({});
  });

  it('rejects a command that Chrome refuses, naming the method', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const navigate = cdp.send('Page.navigate', { url: 'x' }, NoResult);
    chrome.reply({ id: 1, error: { code: -32602, message: 'Invalid parameters', data: 'url' } });
    const error = await navigate.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CdpError);
    expect(error).toMatchObject({
      message: 'CDP Page.navigate: Invalid parameters (url)',
      method: 'Page.navigate',
      code: -32602,
    });
  });

  it('rejects a result of the wrong shape', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const version = cdp.send('Browser.getVersion', {}, Version);
    chrome.reply({ id: 1, result: { product: 42 } });
    await expect(version).rejects.toThrow(/CDP Browser.getVersion: unexpected result/);
  });

  it('fails a command that gets no answer in time', async () => {
    const cdp = new CdpConnection(new FakeChrome(), { timeoutMs: 10 });
    await expect(cdp.send('Page.captureScreenshot', {}, NoResult)).rejects.toThrow(
      'CDP Page.captureScreenshot: no answer within 10 ms',
    );
  });

  it('waits without a timer when a command has no time limit', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome, { timeoutMs: 10 });
    const result = cdp.send('Runtime.evaluate', {}, NoResult, { timeoutMs: Infinity });
    await new Promise((resolve) => setTimeout(resolve, 30));
    chrome.reply({ id: 1, result: { done: true } });
    await expect(result).resolves.toEqual({ done: true });
  });

  it('delivers events with their session until unsubscribed', () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const seen: unknown[] = [];
    const stop = cdp.on('Page.loadEventFired', (params, sessionId) => {
      seen.push([params, sessionId]);
    });
    chrome.reply({ method: 'Page.loadEventFired', params: { timestamp: 1 }, sessionId: 'S1' });
    chrome.reply({ method: 'Page.frameNavigated', params: {} });
    stop();
    chrome.reply({ method: 'Page.loadEventFired', params: { timestamp: 2 } });
    expect(seen).toEqual([[{ timestamp: 1 }, 'S1']]);
  });

  it('fails the waiting commands of one session only when it is cancelled', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const tab = cdp.send('Runtime.evaluate', {}, NoResult, { sessionId: 'S1' });
    const other = cdp.send('Runtime.evaluate', {}, NoResult, { sessionId: 'S2' });
    cdp.cancelSession('S1', 'the page was closed');
    await expect(tab).rejects.toThrow('CDP Runtime.evaluate: the page was closed');
    chrome.reply({ id: 2, result: { value: 1 } });
    await expect(other).resolves.toEqual({ value: 1 });
  });

  it('fails waiting commands, and later ones, when Chrome goes away', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const waiting = cdp.send('Page.captureScreenshot', {}, NoResult);
    chrome.hangUp(new Error('EPIPE'));
    await expect(waiting).rejects.toThrow(
      'CDP Page.captureScreenshot: Chrome closed the DevTools connection',
    );
    await expect(cdp.send('Page.enable', {}, NoResult)).rejects.toThrow(
      'CDP Page.enable: Chrome closed the DevTools connection',
    );
    await expect(cdp.closed).resolves.toMatchObject({ message: 'EPIPE' });
  });

  it('gives up on the connection when Chrome sends something unreadable', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome);
    const waiting = cdp.send('Page.enable', {}, NoResult);
    chrome.reply('{"id":');
    await expect(waiting).rejects.toThrow('Chrome sent a message that is not JSON');
    expect(chrome.closedByClient).toBe(true);
  });

  it('ignores answers to commands that already timed out', async () => {
    const chrome = new FakeChrome();
    const cdp = new CdpConnection(chrome, { timeoutMs: 10 });
    await expect(cdp.send('Page.enable', {}, NoResult)).rejects.toThrow('no answer');
    chrome.reply({ id: 1, result: {} });
    const next = cdp.send('Page.enable', {}, NoResult);
    chrome.reply({ id: 2, result: {} });
    await expect(next).resolves.toEqual({});
  });
});

describe('PipeTransport', () => {
  function pipes() {
    const toChrome = new PassThrough();
    const fromChrome = new PassThrough();
    const transport = new PipeTransport(toChrome, fromChrome);
    const received: string[] = [];
    let closed = 0;
    transport.listen(
      (message) => received.push(message),
      () => (closed += 1),
    );
    return { toChrome, fromChrome, transport, received, closed: () => closed };
  }

  it('ends every message with a zero byte', () => {
    const { toChrome, transport } = pipes();
    transport.send('{"id":1}');
    transport.send('{"id":2}');
    expect(readAll(toChrome)).toBe('{"id":1}\0{"id":2}\0');
  });

  it('splits on zero bytes across chunks, keeping split characters whole', async () => {
    const { fromChrome, received } = pipes();
    const text = Buffer.from('{"a":"ключ"}\0{"b":1}\0{"c"', 'utf8');
    const cut = text.indexOf(Buffer.from('ю')) + 1;
    fromChrome.write(text.subarray(0, cut));
    fromChrome.write(text.subarray(cut));
    fromChrome.write(Buffer.from(':2}\0'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(received).toEqual(['{"a":"ключ"}', '{"b":1}', '{"c":2}']);
  });

  it('reports the end of Chrome output once', async () => {
    const { fromChrome, closed } = pipes();
    fromChrome.end();
    fromChrome.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed()).toBe(1);
  });

  it('stops writing after close', () => {
    const { toChrome, transport } = pipes();
    transport.close();
    transport.send('{"id":1}');
    expect(toChrome.writableEnded).toBe(true);
    expect(readAll(toChrome)).toBe('');
  });
});

/** Everything written so far; read() may hand out one write at a time. */
function readAll(stream: PassThrough): string {
  let text = '';
  for (let chunk: unknown = stream.read(); chunk !== null; chunk = stream.read()) {
    if (!Buffer.isBuffer(chunk)) throw new Error('Expected a Buffer');
    text += chunk.toString('utf8');
  }
  return text;
}
