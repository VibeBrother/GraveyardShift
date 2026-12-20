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

  assert.ok(serverReady, "The local web server did not start.");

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

  // Start a real run and verify the core round/player state.
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.locator("#play").click();
  await page.waitForFunction(
    () =>
      typeof playing !== "undefined" &&
      playing === true &&
      typeof round !== "undefined" &&
      round === 1 &&
      typeof P !== "undefined" &&
      P.hp > 0,
    null,
    { timeout: 15_000 },
  );

  const initialGameState = await page.evaluate(() => ({
    round,
    health: P.hp,
    points: P.points,
    ammo: current().clip,
    queuedZombies: toSpawn,
  }));

  assert.equal(initialGameState.round, 1, "A new run should start at round 1.");
  assert.ok(initialGameState.health > 0, "The player should start alive.");
  assert.ok(initialGameState.points >= 0, "Starting points should be initialized.");
  assert.ok(initialGameState.ammo > 0, "The starting weapon should have ammunition.");
  assert.ok(initialGameState.queuedZombies > 0, "The first wave should be queued.");

  // Allow the opening break timer to finish and confirm a zombie actually spawns.
  await page.waitForFunction(
    () => typeof zombies !== "undefined" && zombies.some((zombie) => zombie.hp > 0),
    null,
    { timeout: 25_000 },
  );

  // Exercise the production damage/kill path deterministically against a live zombie.
  const damageAndScore = await page.evaluate(() => {
    const victim = zombies.find((zombie) => zombie.hp > 0);
    if (!victim) throw new Error("No live zombie was available for the damage test.");

    const startingHealth = victim.hp;
    const startingPoints = P.points;
    const startingKills = P.kills;

    damage(victim, 1, false);
    const healthAfterHit = victim.hp;
    damage(victim, victim.hp + 1, false);

    return {
      startingHealth,
      healthAfterHit,
      startingPoints,
      pointsAfterKill: P.points,
      startingKills,
      killsAfter: P.kills,
      zombieRemoved: !zombies.includes(victim),
    };
  });

  assert.ok(
    damageAndScore.healthAfterHit < damageAndScore.startingHealth,
    "A damage event should reduce zombie health.",
  );
  assert.ok(
    damageAndScore.pointsAfterKill > damageAndScore.startingPoints,
    "Killing a zombie should award points.",
  );
  assert.equal(
    damageAndScore.killsAfter,
    damageAndScore.startingKills + 1,
    "Killing a zombie should increment the player's kill count.",
  );
  assert.equal(damageAndScore.zombieRemoved, true, "A killed zombie should leave the active wave.");

  // Exercise the normal mouse firing input and verify it consumes ammunition.
  const ammoBeforeShot = await page.evaluate(() => current().clip);
  await page.mouse.move(680, 450);
  await page.mouse.down();
  try {
    await page.waitForFunction(
      (previousAmmo) => current().clip < previousAmmo,
      ammoBeforeShot,
      { timeout: 5_000 },
    );
  } finally {
    await page.mouse.up();
  }

  assert.deepEqual(
    pageErrors,
    [],
    `The game raised uncaught JavaScript errors:\n${pageErrors.join("\n\n")}`,
  );

  console.log(
    "Gameplay browser test passed: the game loaded on desktop/mobile sizes, started round 1, spawned a zombie, reduced zombie health, awarded kill points, and consumed ammo when firing without uncaught JavaScript errors.",
  );
} finally {
  if (browser) {
    await browser.close();
  }

  server.kill("SIGTERM");
}
