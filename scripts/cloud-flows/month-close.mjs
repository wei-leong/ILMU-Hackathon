// Browser flow: view Dashboard, close last month as Mom, then reopen as Admin (Katte).
export default async function monthCloseFlow({ page, shot, openAs }) {
  await page.goto("/dashboard");
  await page.getByText("总览").waitFor();
  await shot("dashboard");

  await page.goto("/close");
  await page.getByLabel("现金盘点").waitFor();
  await shot("close-open");

  await page.getByLabel("现金盘点").fill("100");
  await page.getByLabel("TnG 盘点").fill("50");
  await page.getByLabel("差异说明").fill("verified tally");
  await page.getByRole("button", { name: "确认月结" }).click();
  await page.getByText("只有管理员可以重开已月结的月份。").waitFor();
  await shot("closed-by-mom");

  // Open as Admin (Katte) and reopen the month
  const adminPage = await openAs("katte");
  await adminPage.goto("/close");
  await adminPage.getByRole("button", { name: "重新开启月份" }).click();
  await adminPage.getByLabel("重开原因").fill("adjust utility bill");
  await adminPage.getByRole("button", { name: "确认重开" }).click();
  await adminPage.getByRole("button", { name: "确认月结" }).waitFor();
  await shot("reopened-by-admin", adminPage);
}
