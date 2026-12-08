import {
  defaultSnapshotReviewPolicy,
  normalizeSnapshotReviewPolicy,
  type SnapshotReviewPolicy
} from "./snapshot-history";

export async function readSnapshotReviewPolicy(env: NodeJS.ProcessEnv = process.env): Promise<SnapshotReviewPolicy> {
  const { openStores } = await import("./store");
  return normalizeSnapshotReviewPolicy(await (await openStores(env)).reviewPolicy.read());
}

export async function writeSnapshotReviewPolicy(
  policy: Partial<SnapshotReviewPolicy>,
  env: NodeJS.ProcessEnv = process.env
): Promise<SnapshotReviewPolicy> {
  const nextPolicy = normalizeSnapshotReviewPolicy(policy);
  const { openStores } = await import("./store");
  await (await openStores(env)).reviewPolicy.write(nextPolicy);
  return nextPolicy;
}

export async function resetSnapshotReviewPolicy(env: NodeJS.ProcessEnv = process.env): Promise<SnapshotReviewPolicy> {
  return writeSnapshotReviewPolicy(defaultSnapshotReviewPolicy, env);
}
