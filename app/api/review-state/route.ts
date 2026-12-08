import { NextRequest, NextResponse } from "next/server";
import { getAdminAuthStatus } from "@/lib/admin-auth";
import { ReviewStateInputError, normalizeStoredReviewState } from "@/lib/review-state";
import { openStores, resolveStorageBackend } from "@/lib/store";
import { redactSecrets } from "@/lib/store/redact";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const denied = denyUnlessAdmin(request);
  if (denied) return denied;
  return NextResponse.json(await readSharedReviewState());
}

export async function PUT(request: NextRequest) {
  const denied = denyUnlessAdmin(request);
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Review state must be JSON" }, { status: 400 });
  }

  try {
    const result = await writeSharedReviewState(body);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    if (error instanceof ReviewStateInputError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Review state write failed";
    console.warn(`Review state write failed: ${redactSecrets(message)}`);
    return NextResponse.json({ backend: "file", shared: false });
  }
}

export async function readSharedReviewState(env: NodeJS.ProcessEnv = process.env) {
  const resolved = await resolveStorageBackend(env);
  if (resolved.backend !== "supabase") {
    return { backend: resolved.backend, shared: false };
  }
  try {
    const snapshot = await (await openStores(env)).reviewState.read();
    return {
      backend: "supabase" as const,
      revisions: snapshot.revisions,
      shared: true,
      state: snapshot.state
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Review state read failed";
    console.warn(`Review state read failed: ${redactSecrets(message, env)}`);
    return { backend: "file" as const, shared: false };
  }
}

export async function writeSharedReviewState(body: unknown, env: NodeJS.ProcessEnv = process.env) {
  const resolved = await resolveStorageBackend(env);
  if (resolved.backend !== "supabase") {
    return { body: { backend: resolved.backend, shared: false }, status: 200 };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ReviewStateInputError("Review state must be an object");
  }
  const record = body as Record<string, unknown>;
  const state = normalizeStoredReviewState(record.state);
  const expected = readRevisions(record.revisions);
  const result = await (await openStores(env)).reviewState.write(state, expected);
  const payload = {
    backend: "supabase" as const,
    revisions: result.snapshot.revisions,
    shared: true,
    state: result.snapshot.state
  };
  if (!result.ok) {
    return {
      body: { ...payload, error: "Review state changed on another screen" },
      status: 409
    };
  }
  return { body: payload, status: 200 };
}

function denyUnlessAdmin(request: NextRequest) {
  const adminStatus = getAdminAuthStatus(request);
  if (adminStatus.authenticated) return undefined;
  return NextResponse.json(
    { error: "Admin authentication required" },
    { status: adminStatus.configured ? 401 : 503 }
  );
}

function readRevisions(value: unknown) {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ReviewStateInputError("Review revisions must be an object");
  }
  const revisions: Record<string, string> = {};
  for (const [key, revision] of Object.entries(value)) {
    if (typeof revision !== "string" || !revision.trim()) {
      throw new ReviewStateInputError("Review revisions must be text");
    }
    revisions[key] = revision;
  }
  return revisions;
}
