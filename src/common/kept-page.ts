/* SPDX-License-Identifier: GPL-3.0-or-later */

type Page = Awaited<ReturnType<typeof WebViewPage.create>>;

/** The globals a drawing reaches inside the WebView; this runtime has no DOM of its own. */
export type CanvasScope = {
  Image: new () => { src: string; decode(): Promise<void> };
  document: {
    createElement(name: "canvas"): {
      width: number;
      height: number;
      getContext(kind: "2d"): {
        drawImage(image: unknown, x: number, y: number, width: number, height: number): void;
      } | null;
      toDataURL(type: string, quality: number): string;
    };
  };
};

/**
 * One WebView page kept open for a source that draws page after page. The app gives a source
 * one WebView at a time, so opening one per drawing made each wait for the last to close and
 * load its own document; kept open, a drawing costs only the drawing. It closes itself after
 * 30 idle seconds.
 */
export class KeptPage {
  private opened: Promise<Page> | undefined;
  /** A page runs one action at a time, so drawings take their turn. */
  private turn: Promise<unknown> = Promise.resolve();

  /** `url` is a script-free document on the origin the drawing needs. */
  constructor(private readonly url: string) {}

  /**
   * Runs `draw` inside the page, where nothing outside its own body is in scope. That includes
   * the helper the bundler puts in place of `async`, so it has to be written without.
   */
  run<Args extends unknown[]>(
    draw: (...args: Args) => Promise<string>,
    ...args: Args
  ): Promise<string> {
    if (typeof WebViewPage === "undefined") {
      throw new Error("This version of Mana cannot join this page (no WebView support).");
    }
    const drawn = this.turn.then(() => this.attempt(draw, args));
    this.turn = drawn.catch(() => undefined);
    return drawn;
  }

  /** Closes the page after whatever is running in it; the next action opens a new one. */
  close(): Promise<void> {
    const closed = this.turn.then(async () => {
      const { opened } = this;
      this.opened = undefined;
      await opened?.then((page) => page.close()).catch(() => undefined);
    });
    this.turn = closed;
    return closed;
  }

  private async open(): Promise<Page> {
    const page = await WebViewPage.create({ timeout: 60 });
    await page.goto(this.url, { waitUntil: "domcontentloaded" });
    return page;
  }

  /** A page that closed itself while idle is opened again, once. */
  private async attempt<Args extends unknown[]>(
    draw: (...args: Args) => Promise<string>,
    args: Args,
  ): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      this.opened ??= this.open();
      const { opened } = this;
      try {
        return await (await opened).evaluate(draw, ...args);
      } catch (error) {
        if (this.opened === opened) this.opened = undefined;
        if (attempt > 0) throw error;
        await opened.then((page) => page.close()).catch(() => undefined);
      }
    }
  }
}
