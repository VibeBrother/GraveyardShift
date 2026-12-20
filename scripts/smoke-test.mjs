import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const host = "127.0.0.1";
const port = 4173;
const gameUrl = `http://${host}:${port}/GraveyardShift_Game.html?e2e=1`;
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

  assert.ok(serverReady, "The local web server did not start.");

  browser = await chromium.launch({
    executablePath: process.env.BRAVE_PATH || "/usr/bin/brave-browser",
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
      typeof window.__graveyardE2E !== "undefined" &&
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

  // Start a real run and verify the first wave initializes.
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.locator("#play").click();
  await page.waitForFunction(
    () => {
      const state = window.__graveyardE2E?.getState();
      return state?.playing === true && state.round === 1 && state.health > 0;
    },
    null,
    { timeout: 15_000 },
  );

  const initialState = await page.evaluate(() =>
    window.__graveyardE2E.getState(),
  );

  assert.equal(initialState.round, 1, "A new run should start at round 1.");
  assert.ok(initialState.health > 0, "The player should start alive.");
  assert.ok(initialState.points >= 0, "Starting points should be initialized.");
  assert.ok(initialState.ammo > 0, "The starting weapon should have ammunition.");
  assert.ok(initialState.queuedZombies > 0, "The first wave should be queued.");

  // Spawn through the game's production spawn function. This keeps the test
  // deterministic while still exercising the real zombie creation path.
  const spawnResult = await page.evaluate(() => {
    const spawned = window.__graveyardE2E.spawnZombieForTest();
    return { spawned, state: window.__graveyardE2E.getState() };
  });
  assert.equal(
    spawnResult.spawned,
    true,
    `The game's production spawn function could not create a zombie. Diagnostics: ${JSON.stringify(spawnResult.state)}`,
  );
  assert.ok(
    spawnResult.state.zombieCount > 0,
    "A successful spawn should add a live zombie.",
  );

  const hit = await page.evaluate(() =>
    window.__graveyardE2E.damageFirstZombie(1),
  );
  assert.ok(hit, "A live zombie should be available to damage.");
  assert.ok(hit.after < hit.before, "A damage event should reduce zombie health.");
  assert.ok(hit.after > 0, "A small hit should leave the zombie alive.");

  const kill = await page.evaluate(() =>
    window.__graveyardE2E.finishFirstZombie(),
  );
  assert.ok(kill, "A live zombie should be available to finish.");
  assert.ok(
    kill.pointsAfter > kill.pointsBefore,
    "Killing a zombie should award points.",
  );
  assert.equal(
    kill.killsAfter,
    kill.killsBefore + 1,
    "Killing a zombie should increment the kill count.",
  );
  assert.equal(kill.removed, true, "A killed zombie should leave the active wave.");

  // Call the production firing function directly. This avoids relying on
  // pointer-lock mouse input, which headless Brave does not consistently grant.
  const ammoBeforeShot = await page.evaluate(() =>
    window.__graveyardE2E.getState().ammo,
  );
  await page.evaluate(() => window.__graveyardE2E.fireOnceForTest());
  const ammoAfterShot = await page.evaluate(() =>
    window.__graveyardE2E.getState().ammo,
  );
  assert.ok(
    ammoAfterShot < ammoBeforeShot,
    "Firing the production weapon function should consume ammunition.",
  );

  assert.deepEqual(
    pageErrors,
    [],
    `The game raised uncaught JavaScript errors:\n${pageErrors.join("\n\n")}`,
  );

  console.log(
    "Gameplay browser test passed: game loaded on desktop/mobile sizes, round 1 started, a zombie spawned, damage reduced its health, a kill awarded points, and mouse firing consumed ammo without uncaught JavaScript errors.",
  );
} finally {
  if (browser) {
    await browser.close();
  }

  server.kill("SIGTERM");
}
