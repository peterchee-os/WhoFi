import assert from "node:assert/strict";
import test from "node:test";
import { countCompanyReviewDevices, listCompanyReviewDevices } from "../../lib/company-review.ts";
import { summarizeCompanies } from "../../lib/company-summary.ts";
import { demoDevices } from "../../lib/demo-data.ts";

test("company review lists conflict before unmapped and can ignore them", () => {
  const items = listCompanyReviewDevices(demoDevices, []);
  assert.deepEqual(items.map((device) => device.companyAttribution?.status), ["conflict", "unmapped"]);
  assert.equal(countCompanyReviewDevices(demoDevices, [items[0]?.id ?? ""]), 1);
  assert.equal(listCompanyReviewDevices(demoDevices, items.map((device) => device.id)).length, 0);
});

test("partial matches stay behind the toggle", () => {
  const hidden = listCompanyReviewDevices(demoDevices, []);
  assert.equal(hidden.some((device) => device.companyAttribution?.status === "vlan_only"), false);
  const shown = listCompanyReviewDevices(demoDevices, [], true);
  assert.equal(shown.some((device) => device.companyAttribution?.status === "vlan_only"), true);
  assert.equal(shown.some((device) => device.companyAttribution?.status === "credential_only"), true);
});

test("company totals equal the devices in each group", () => {
  const summaries = summarizeCompanies(demoDevices);
  const counted = summaries.reduce((sum, summary) => sum + summary.devices.length, 0);
  assert.equal(counted, demoDevices.length);
  assert.equal(summaries.some((summary) => summary.label === "Unmapped"), true);
  assert.equal(summaries.some((summary) => summary.label === "Unknown"), true);
  assert.equal(summaries.at(-1)?.label, "Unknown");
  assert.equal(summaries.at(-2)?.label, "Unmapped");
  for (const summary of summaries) {
    const bytes = summary.devices.reduce((sum, device) => sum + device.rxBytes + device.txBytes, 0);
    assert.equal(summary.totalBytes, bytes);
  }
});
