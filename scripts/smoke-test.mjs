import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const host = "127.0.0.1";
const port = 4173;
const gameUrl = `http://${host}:${port}/GraveyardShift_Game.html`;
const server = spawn(
  "python3",
  ["-m", "http.server", String(port), "--bind", host],
  { stdio: "ignore" },
);

let browser;

try {
  let serverReady = false;

  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Local web server exited with code ${server.exitCode}.`);
    }

    try {
      const response = await fetch(gameUrl);
      if (response.ok) {
        serverReady = true;
        break;
      }
    } catch {
      // The server may need another moment to start.
    }

    await delay(250);
  }

  assert.ok(serverReady, "The local game server did not start.");

  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });

  const page = await browser.newPage({
    viewport: { width: 1365, height: 900 },
  });
  const pageErrors = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.stack || error.message);
  });

  await page.goto(gameUrl, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });

  await page.locator("#menu").waitFor({
    state: "visible",
    timeout: 60_000,
  });

  await page.waitForFunction(
    () =>
      typeof window.THREE !== "undefined" &&
      Array.from(document.querySelectorAll("body > canvas")).some(
        (canvas) => canvas.id !== "menuStoreCanvas",
      ),
    null,
    { timeout: 60_000 },
  );

  const menuState = await page.evaluate(() => {
    const menu = document.querySelector("#menu");
    const startButton = document.querySelector("#play");
    const modeSelect = document.querySelector("#gameModeSelect");

    return {
      menuVisible: Boolean(menu && getComputedStyle(menu).display !== "none"),
      startButtonReady: Boolean(startButton && !startButton.disabled),
      modeSelectReady: Boolean(modeSelect && modeSelect.options.length > 1),
      threeJsLoaded: typeof window.THREE !== "undefined",
      rendererCanvasPresent: Array.from(
        document.querySelectorAll("body > canvas"),
      ).some((canvas) => canvas.id !== "menuStoreCanvas"),
    };
  });

  for (const [check, passed] of Object.entries(menuState)) {
    assert.equal(passed, true, `Game smoke test failed: ${check}`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator("#menu").isVisible(), true);
  assert.equal(await page.locator("#play").isVisible(), true);

  assert.deepEqual(
    pageErrors,
    [],
    `The game raised uncaught JavaScript errors:\n${pageErrors.join("\n\n")}`,
  );

  console.log(
    "Browser smoke test passed: Three.js loaded, the game menu and start controls rendered, and desktop/mobile layouts loaded without uncaught JavaScript errors.",
  );
} finally {
  if (browser) {
    await browser.close();
  }

  server.kill("SIGTERM");
}
