import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PasskeyRequestError,
  PubKeyPasskeyRequestError,
  type PasskeyRegistrationResult,
} from "@geektr.cloud/acrux-auth";
import type { PubKeyClientSubmitPayload } from "@/components/acrux-ui/auth";

const mocks = vi.hoisted(() => ({
  buildMessage: vi.fn((uuid: string, credential: { id: string; public_key: string }) =>
    [uuid, credential.id, credential.public_key].join(":"),
  ),
  getKeys: vi.fn(),
  refreshKeys: vi.fn(),
  registerPasskey: vi.fn(),
  registerPubKeyPasskey: vi.fn(),
  supportsPasskeys: vi.fn(),
}));

vi.mock("@geektr.cloud/acrux-auth", () => ({
  buildPubKeyCredentialProofMessage: mocks.buildMessage,
  getPubKeyPasskeyKeys: mocks.getKeys,
  refreshPubKeyPasskeyKeys: mocks.refreshKeys,
  registerPasskey: mocks.registerPasskey,
  registerPubKeyPasskey: mocks.registerPubKeyPasskey,
  supportsPasskeys: mocks.supportsPasskeys,
  PasskeyRequestError: class PasskeyRequestError extends Error {
    readonly status: number;

    constructor(status: number) {
      super(`Passkey request failed with status ${status}`);
      this.name = "PasskeyRequestError";
      this.status = status;
    }
  },
  PubKeyPasskeyRequestError: class PubKeyPasskeyRequestError extends Error {
    readonly status: number;

    constructor(status: number) {
      super(`PubKey passkey request failed with status ${status}`);
      this.name = "PubKeyPasskeyRequestError";
      this.status = status;
    }
  },
}));

import {
  PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT,
  usePubKeyEnrollmentWorkflow,
  type PubKeyEnrollmentMode,
} from "./pubkey-enrollment";

const credential: PasskeyRegistrationResult = {
  id: "credential-id",
  public_key: "cose-public-key",
  metadata: {
    aaguid: "00000000-0000-0000-0000-000000000000",
    fmt: "none",
    counter: 0,
    transports: ["internal"],
    backup_eligible: false,
    backed_up: false,
    device_type: "singleDevice",
  },
};
const resolvedKey = {
  fingerprint: "0123456789ABCDEF0123456789ABCDEF01234567",
  armoredKey: "-----BEGIN PGP PUBLIC KEY BLOCK-----",
  suggested_usernames: [],
};
const submission: PubKeyClientSubmitPayload = {
  fingerprint: resolvedKey.fingerprint,
  signature: "-----BEGIN PGP SIGNATURE-----\nsigned\n-----END PGP SIGNATURE-----",
};

const setup = (mode: PubKeyEnrollmentMode = "settings") => {
  const effects = {
    enrolled: vi.fn().mockResolvedValue(undefined),
    reconciled: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(false),
    checkSession: vi.fn().mockResolvedValue(true),
  };
  const workflow = usePubKeyEnrollmentWorkflow({ mode, showName: mode === "settings", effects });
  return { workflow, effects };
};

beforeEach(() => {
  mocks.buildMessage.mockClear();
  mocks.getKeys.mockReset().mockResolvedValue({ status: "ready", keys: [resolvedKey] });
  mocks.refreshKeys.mockReset().mockResolvedValue({ status: "ready", keys: [resolvedKey] });
  mocks.registerPasskey.mockReset().mockResolvedValue(credential);
  mocks.registerPubKeyPasskey.mockReset().mockResolvedValue({ registered: true, id: credential.id });
  mocks.supportsPasskeys.mockReset().mockResolvedValue(true);
});

describe("pubkey enrollment workflow", () => {
  it("creates a credential-only proof and completes a confirmed registration", async () => {
    const { workflow, effects } = setup();
    workflow.state.passkeyName = "  Work key  ";

    await workflow.createPasskey();

    expect(mocks.buildMessage).toHaveBeenCalledWith(expect.any(String), credential);
    expect(workflow.state.credential).toEqual(credential);
    expect(workflow.state.message).toContain(`:${credential.id}:${credential.public_key}`);
    expect(workflow.state.enrolled).toBe(false);

    await workflow.submit(submission);

    expect(mocks.registerPubKeyPasskey).toHaveBeenCalledWith({
      fingerprint: submission.fingerprint,
      message: workflow.state.message,
      signature: submission.signature,
      credential: { id: credential.id, public_key: credential.public_key },
      metadata: credential.metadata,
    });
    expect(workflow.state.submission).toEqual(submission);
    expect(workflow.state.enrolled).toBe(true);
    expect(workflow.state.outcome).toBe("confirmed");
    expect(effects.enrolled).toHaveBeenCalledWith({ id: credential.id, name: "Work key" });
    expect(effects.refresh).not.toHaveBeenCalled();
    expect(effects.checkSession).not.toHaveBeenCalled();
  });

  it("keeps cancellation distinct from an uncertain transport outcome", async () => {
    const { workflow, effects } = setup("bootstrap");
    mocks.registerPasskey.mockRejectedValueOnce(new DOMException("Cancelled", "NotAllowedError"));

    await workflow.createPasskey();

    expect(workflow.state.createError).toBe("Passkey 创建已取消或未完成，请重试。");
    expect(workflow.state.credential).toBeNull();
    expect(workflow.state.message).toBe("");
    expect(workflow.state.outcome).toBe("pending");
    expect(effects.refresh).not.toHaveBeenCalled();
    expect(effects.checkSession).not.toHaveBeenCalled();
  });

  it("retains proof material after signature verification fails without reconciling", async () => {
    const { workflow, effects } = setup();
    await workflow.createPasskey();
    mocks.registerPubKeyPasskey.mockRejectedValueOnce(new PubKeyPasskeyRequestError(401));

    await workflow.submit(submission);

    expect(workflow.state.submitError).toBe("GPG 签名验证失败，请确认所选公钥、待签名内容与 armored 签名一致。");
    expect(workflow.state.credential).toEqual(credential);
    expect(workflow.state.message).toContain(credential.id);
    expect(workflow.state.submission).toEqual(submission);
    expect(workflow.state.enrolled).toBe(false);
    expect(effects.checkSession).toHaveBeenCalledOnce();
    expect(effects.refresh).not.toHaveBeenCalled();
  });

  it("retains the same credential, message, and signature for retry after reconciliation fails", async () => {
    const { workflow, effects } = setup();
    await workflow.createPasskey();
    const retainedCredential = workflow.state.credential;
    const retainedMessage = workflow.state.message;
    mocks.registerPubKeyPasskey.mockRejectedValueOnce(new TypeError("offline"));
    effects.refresh.mockRejectedValueOnce(new Error("list unavailable"));

    await workflow.submit(submission);

    expect(workflow.state.submitError).toBe(
      "网络错误，授权登记结果未确认；当前 Passkey 与签名消息会保留，请等待配置核对完成。",
    );
    expect(workflow.state.outcome).toBe("uncertain");
    expect(workflow.state.reconciling).toBe(false);
    expect(workflow.state.credential).toBe(retainedCredential);
    expect(workflow.state.message).toBe(retainedMessage);
    expect(workflow.state.submission).toEqual(submission);
    expect(effects.enrolled).not.toHaveBeenCalled();

    await workflow.submit(submission);

    expect(mocks.registerPasskey).toHaveBeenCalledTimes(1);
    expect(mocks.registerPubKeyPasskey).toHaveBeenCalledTimes(2);
    expect(workflow.state.credential).toBe(retainedCredential);
    expect(workflow.state.message).toBe(retainedMessage);
    expect(workflow.state.submission).toEqual(submission);
    expect(workflow.state.enrolled).toBe(true);
    expect(effects.enrolled).toHaveBeenCalledOnce();
  });

  it("leaves registration pending after a successful reconciliation finds no credential", async () => {
    const { workflow, effects } = setup();
    await workflow.createPasskey();
    mocks.registerPubKeyPasskey.mockRejectedValueOnce(new TypeError("offline"));

    await workflow.submit(submission);

    expect(effects.refresh).toHaveBeenCalledWith(credential.id);
    expect(workflow.state.outcome).toBe("pending");
    expect(workflow.state.enrolled).toBe(false);
    expect(workflow.state.credential).toEqual(credential);
    expect(workflow.state.submission).toEqual(submission);
    expect(effects.reconciled).not.toHaveBeenCalled();
  });

  it("completes through reconciliation when the unknown submission is found", async () => {
    const { workflow, effects } = setup();
    workflow.state.passkeyName = "Recovered key";
    await workflow.createPasskey();
    mocks.registerPubKeyPasskey.mockRejectedValueOnce(new TypeError("offline"));
    effects.refresh.mockResolvedValueOnce(true);

    await workflow.submit(submission);

    expect(workflow.state.enrolled).toBe(true);
    expect(workflow.state.outcome).toBe("confirmed");
    expect(workflow.state.reconciling).toBe(false);
    expect(workflow.state.submitError).toBeNull();
    expect(effects.enrolled).not.toHaveBeenCalled();
    expect(effects.reconciled).toHaveBeenCalledWith({ id: credential.id, name: "Recovered key" });
  });

  it("reconciles uncertain bootstrap creation without a session continuation", async () => {
    const { workflow, effects } = setup("bootstrap");
    mocks.registerPasskey.mockRejectedValueOnce(new PasskeyRequestError(500));

    await workflow.createPasskey();

    expect(workflow.state.createError).toBe("服务器未能确认创建结果，请等待配置核对完成。");
    expect(workflow.state.outcome).toBe("pending");
    expect(effects.refresh).toHaveBeenCalledWith(null);
    expect(effects.checkSession).not.toHaveBeenCalled();
    expect(effects.reconciled).not.toHaveBeenCalled();
  });

  it("owns session-expired state and skips reconciliation after a 401", async () => {
    const { workflow, effects } = setup();
    await workflow.createPasskey();
    mocks.registerPubKeyPasskey.mockRejectedValueOnce(new PubKeyPasskeyRequestError(401));
    effects.checkSession.mockResolvedValueOnce(false);

    await workflow.submit(submission);

    expect(workflow.state.sessionExpired).toBe(true);
    expect(workflow.state.sessionChecking).toBe(false);
    expect(workflow.state.submitError).toBe(PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT);
    expect(workflow.state.credential).toEqual(credential);
    expect(workflow.state.message).toContain(credential.id);
    expect(workflow.state.submission).toEqual(submission);
    expect(effects.refresh).not.toHaveBeenCalled();
    expect(effects.enrolled).not.toHaveBeenCalled();
  });
});
