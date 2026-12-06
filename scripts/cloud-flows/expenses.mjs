// Browser flow: add an Operating Expense and verify it persists after reload.
export default async function expensesFlow({ page, shot }) {
  await page.goto("/expenses");
  await page.getByLabel("金额").waitFor();
  await shot("expenses-initial");

  await page.getByRole("button", { name: "水电" }).click();
  await page.getByLabel("金额").fill("165.50");
  await page.getByLabel("备注").fill("TNB");
  await page.getByRole("button", { name: "添加" }).click();
  await page.getByText("已保存 ✓").waitFor();
  await page.getByText("TNB").waitFor();
  await page.getByText("RM165.50", { exact: true }).first().waitFor();
  await shot("expenses-added");

  await page.reload();
  await page.getByText("TNB").waitFor();
  await page.getByText("RM165.50", { exact: true }).first().waitFor();
  await shot("expenses-reloaded");
}
