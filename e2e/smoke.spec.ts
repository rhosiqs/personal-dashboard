import { expect, test, type Page } from "@playwright/test";

async function storageIsEmpty(page: Page) {
  return page.evaluate(async () => {
    const dbs = typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
    return { local: localStorage.length, session: sessionStorage.length, idb: dbs.length, cookie: document.cookie };
  });
}

test("dashboard loads, modules work, and the browser stores nothing", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  for (const name of ["Clock", "Calendar", "Month", "Tasks", "Sticky notes", "Project status", "Journal", "Timer", "Stopwatch", "Notebook"]) {
    await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Quick links" })).toHaveCount(0);

  // Sticky note
  const notes = page.getByRole("region", { name: "Sticky notes" });
  await notes.getByRole("button", { name: "New note" }).first().click();
  await notes.getByLabel("Note text (Markdown)").fill("**Buy** milk\n\n- [ ] eggs");
  await notes.getByRole("button", { name: "Done" }).click();
  await expect(notes.locator("strong", { hasText: "Buy" })).toBeVisible();

  // Journal
  const journal = page.getByRole("region", { name: "Journal" });
  await journal.getByLabel("New entry (Markdown)").fill("Smoke test entry");
  await journal.getByRole("button", { name: "Save entry" }).click();
  await expect(journal.getByText("Smoke test entry")).toBeVisible();

  // Project
  const projects = page.getByRole("region", { name: "Project status" });
  await projects.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("dialog").getByLabel("Name").fill("Dashboard");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(projects.getByText("Dashboard", { exact: true })).toBeVisible();

  // Notebook
  const nb = page.getByRole("region", { name: "Notebook" });
  await nb.getByRole("button", { name: "New file" }).first().click();
  await page.getByRole("dialog").getByLabel(/File name/).fill("hello.py");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await nb.locator(".cm-content").click();
  await page.keyboard.type("print('hi')");
  await page.keyboard.press("Control+s");
  await expect(nb.getByText("Saved", { exact: true })).toBeVisible();

  // Timer and Stopwatch
  const timer = page.getByRole("region", { name: "Timer", exact: true });
  await timer.getByRole("button", { name: "Start" }).click();
  await expect(timer.getByRole("button", { name: "Pause" })).toBeVisible();
  const sw = page.getByRole("region", { name: "Stopwatch", exact: true });
  await sw.getByRole("button", { name: "Start" }).click();
  await expect(sw.getByRole("button", { name: "Lap" })).toBeEnabled();

  // Edit layout shows Add widget with Quick links hidden
  await page.getByRole("button", { name: "Edit layout" }).click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.locator(".hidden-list summary").click(); // this tab's hidden widgets are folded under the add list
  await page.getByRole("button", { name: /Quick links\s*Show/ }).click();
  await expect(page.getByRole("region", { name: "Quick links" })).toBeVisible();

  // Wait for saves, reload: everything comes back from the server.
  await expect(page.getByRole("status").filter({ hasText: "Saved" }).first()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByRole("region", { name: "Sticky notes" }).locator("strong", { hasText: "Buy" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Journal" }).getByText("Smoke test entry")).toBeVisible();
  await expect(page.getByRole("region", { name: "Quick links" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Timer", exact: true }).getByRole("button", { name: "Pause" })).toBeVisible();

  // Settings page renders
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("link", { name: "Backup" }).click();
  await expect(page.getByText(/This file contains secrets/)).toBeVisible();

  expect(await storageIsEmpty(page)).toEqual({ local: 0, session: 0, idb: 0, cookie: "" });
  expect(errors).toEqual([]);
});
