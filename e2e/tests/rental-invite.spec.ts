import { expect, test } from "@playwright/test";
import { createHouse, letLot, mail, signUp } from "./helpers";

/**
 * The tenant is invited as the rental is activated: the last step offers it,
 * ticked, and the wizard stays to say how it went. No mail leaves in tests,
 * so the owner is handed the link, which is a valid invitation.
 */
test.setTimeout(240_000);

const owner = { first: "Marc", last: "Reuland", email: mail("invite-owner") };
const tenant = { first: "Lena", last: "Schmit", email: mail("invite-tenant") };

test("activating a rental invites the tenant and hands the owner the link when no e-mail leaves", async ({ page }) => {
  await signUp(page, owner);
  const { propertyId, unitId } = await createHouse(page, `Maison Schmit ${Date.now().toString(36)}`);
  const link = await letLot(page, unitId, tenant, "1250", undefined, true);
  expect(link, "the invitation's link").toMatch(/\/invitation\/[\w-]{32,}/);
  // The Location tab shows the invitation as pending: the tenant has not opened it yet.
  await page.goto(`/app/biens/${propertyId}?onglet=location`);
  await expect(page.getByText(`${tenant.first} ${tenant.last}`).first()).toBeVisible();
});
