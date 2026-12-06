// Browser flow: enter Cash & TnG revenue + a Cost Line on Today's Daily Sheet,
// save, reload to confirm D1 persistence, and verify zh/en language toggle.
export default async function dailySheetFlow({ page, shot }) {
  await page.goto("/");
  await page.getByLabel("现金收入").waitFor();
  await shot("initial");

  await page.getByLabel("现金收入").fill("210.50");
  await page.getByLabel("TnG 收入").fill("85");

  // Add a Cost Line via one-tap Quick Category chip
  await page.getByRole("button", { name: "+ 进货" }).click();
  await page.getByLabel("金额").fill("45");
  await page.getByLabel("备注").fill("ayam");
  await shot("filled");

  // Save with confirmation modal
  await page.getByRole("button", { name: "保存日记账" }).click();
  await page.getByRole("button", { name: "确认" }).click();
  await page.getByText("已保存 ✓").waitFor();
  await shot("saved");

  // Reload to verify real local D1 persistence
  await page.reload();
  await page.getByLabel("现金收入").waitFor();
  const persistedCash = await page.getByLabel("现金收入").inputValue();
  if (persistedCash !== "210.50") {
    throw new Error(`Expected persisted Cash Revenue 210.50, got "${persistedCash}"`);
  }

  // Toggle language to EN and verify
  await page.getByRole("button", { name: "Switch to English" }).click();
  await page.getByText("Daily Gross Profit").waitFor();
  await shot("reloaded-en");
}
