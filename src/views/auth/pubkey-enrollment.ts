import { reactive } from "vue";
import { v7 as uuidv7 } from "uuid";
import {
  buildPubKeyCredentialProofMessage,
  getPubKeyPasskeyKeys,
  PasskeyRequestError,
  PubKeyPasskeyRequestError,
  refreshPubKeyPasskeyKeys,
  registerPasskey,
  registerPubKeyPasskey,
  supportsPasskeys,
  type PasskeyRegistrationResult,
  type PubKeyPasskeyKeysResult,
  type PubKeyPasskeyRegisterResponse,
  type ResolvedPubKey,
} from "@geektr.cloud/acrux-auth";
import type { PubKeyClientSubmitPayload } from "@/components/acrux-ui/auth";

export const PUBKEY_ENROLLMENT_UNSUPPORTED_TEXT =
  "当前浏览器或访问环境不支持 Passkey，请使用支持 WebAuthn 的浏览器，并确保通过 HTTPS 或 localhost 访问。";
export const PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT = "登录状态已失效，正在跳转登录页…";

export type PubKeyEnrollmentMode = "bootstrap" | "settings";
export type PubKeyEnrollmentOutcome = "pending" | "uncertain" | "confirmed";
export type PubKeyEnrollmentKeysState = "loading" | "ready" | "error" | "disabled";

export interface PubKeyEnrollmentCompletion {
  id: string;
  name: string;
}

export interface PubKeyEnrollmentReconciliation {
  id: string | null;
  name: string;
}

/**
 * Host-owned effects only. The workflow retains all enrollment state and decides
 * when registration, reconciliation, or session recovery has completed.
 */
export interface PubKeyEnrollmentEffects {
  enrolled: (completion: PubKeyEnrollmentCompletion) => void | Promise<void>;
  reconciled: (reconciliation: PubKeyEnrollmentReconciliation) => void | Promise<void>;
  /** Refresh host state; true means a bootstrap Passkey or the given credential is now registered. */
  refresh: (credentialId: string | null) => Promise<boolean>;
  /** Settings-only session recovery. False means the session expired and navigation was requested. */
  checkSession?: () => Promise<boolean>;
}

export interface PubKeyEnrollmentState {
  keys: ResolvedPubKey[];
  keysState: PubKeyEnrollmentKeysState;
  keysMessage: string;
  refreshing: boolean;
  fingerprint: string;
  passkeySupported: boolean | null;
  creating: boolean;
  createError: string | null;
  credential: PasskeyRegistrationResult | null;
  passkeyName: string;
  message: string;
  submission: PubKeyClientSubmitPayload | null;
  submitting: boolean;
  submitError: string | null;
  enrolled: boolean;
  outcome: PubKeyEnrollmentOutcome;
  reconciling: boolean;
  sessionChecking: boolean;
  sessionExpired: boolean;
}

export interface PubKeyEnrollmentWorkflow {
  state: PubKeyEnrollmentState;
  initialize: () => Promise<void>;
  reset: () => void;
  loadKeys: () => Promise<void>;
  refreshKeys: () => Promise<void>;
  createPasskey: () => Promise<void>;
  submit: (payload: PubKeyClientSubmitPayload) => Promise<void>;
}

const initialState = (): PubKeyEnrollmentState => ({
  keys: [],
  keysState: "loading",
  keysMessage: "",
  refreshing: false,
  fingerprint: "",
  passkeySupported: null,
  creating: false,
  createError: null,
  credential: null,
  passkeyName: "",
  message: "",
  submission: null,
  submitting: false,
  submitError: null,
  enrolled: false,
  outcome: "pending",
  reconciling: false,
  sessionChecking: false,
  sessionExpired: false,
});

const keysErrorText = (caught: unknown): string => {
  if (caught instanceof PubKeyPasskeyRequestError) {
    if (caught.status === 401 || caught.status === 403) {
      return "公钥请求被服务器拒绝，请刷新页面后重试。";
    }
    if (caught.status === 503) {
      return "公钥服务尚未就绪，请稍后重试。";
    }
    return "公钥加载失败，请稍后重试。";
  }
  return "网络错误，无法连接公钥服务。";
};

const createErrorText = (caught: unknown, mode: PubKeyEnrollmentMode): string => {
  if (caught instanceof DOMException) {
    if (caught.name === "NotAllowedError" || caught.name === "AbortError") {
      return "Passkey 创建已取消或未完成，请重试。";
    }
    if (caught.name === "SecurityError") {
      return "当前环境无法安全创建 Passkey，请通过 HTTPS 或 localhost 访问。";
    }
    if (caught.name === "InvalidStateError") {
      return "认证器报告凭据状态冲突，请更换认证器或重试。";
    }
    if (caught.name === "NotSupportedError") {
      return "当前浏览器或认证器不支持此 Passkey 操作。";
    }
  }
  if (caught instanceof PasskeyRequestError) {
    if (caught.status === 401) {
      return mode === "bootstrap"
        ? "零凭据登记未启用或挑战已过期，请刷新页面后重试。"
        : "登录状态已失效或登记挑战已过期，请刷新页面后重试。";
    }
    if (caught.status === 403) {
      return "登记请求被服务器拒绝，请刷新页面后重试。";
    }
    if (caught.status === 404) {
      return mode === "bootstrap"
        ? "零凭据登记入口已关闭，可能已有其他凭据完成登记；请核对配置，不要重新创建。"
        : "登记入口不可用，请核对凭据列表后重试。";
    }
    if (caught.status === 409) {
      return "已有其他凭据完成登记或配置发生冲突；请核对配置，不要重新创建。";
    }
    if (caught.status === 410) {
      return "登记挑战已过期，请重试。";
    }
    if (caught.status === 413) {
      return "登记内容过大，请更换认证器后重试。";
    }
    if (caught.status === 415) {
      return "登记请求格式不被支持，请刷新页面后重试。";
    }
    if (caught.status === 500) {
      return "服务器未能确认创建结果，请等待配置核对完成。";
    }
    if (caught.status === 503) {
      return "登记服务暂不可用，请稍后重试。";
    }
  }
  if (caught instanceof TypeError) {
    return "网络错误，Passkey 创建结果未确认；请等待配置核对完成。";
  }
  return "Passkey 创建失败，请稍后重试。";
};

const shouldReconcileCreate = (caught: unknown): boolean => {
  if (caught instanceof PasskeyRequestError) {
    return [401, 404, 409, 500].includes(caught.status);
  }
  return caught instanceof TypeError;
};

const submitErrorText = (status: number): string => {
  if (status === 401) {
    return "GPG 签名验证失败，请确认所选公钥、待签名内容与 armored 签名一致。";
  }
  if (status === 403) {
    return "登记请求被服务器拒绝，请刷新页面后重试。";
  }
  if (status === 404) {
    return "登记入口已关闭，可能已有其他凭据完成登记；本次结果未确认，请核对配置。";
  }
  if (status === 409) {
    return "已有其他凭据完成登记或配置发生冲突；本次结果未确认，请核对配置，不要重新创建。";
  }
  if (status === 410) {
    return "签名消息已过期，请重新创建 Passkey 生成新消息。";
  }
  if (status === 413) {
    return "签名内容过大，请检查粘贴内容后重试。";
  }
  if (status === 415) {
    return "登记请求格式不被支持，请刷新页面后重试。";
  }
  if (status === 500) {
    return "服务器未能确认登记结果；当前 Passkey 与签名消息会保留，请等待配置核对完成。";
  }
  if (status === 503) {
    return "登记服务或存储暂不可用，请稍后重试；当前 Passkey 与签名消息会保留。";
  }
  if (status === 400) {
    return "请求内容或签名格式无效，请检查后重试。";
  }
  return "授权登记失败，请稍后重试。";
};

const shouldReconcileSubmit = (caught: unknown): boolean => {
  if (caught instanceof PubKeyPasskeyRequestError) {
    return [404, 409, 500].includes(caught.status) || (caught.status >= 200 && caught.status < 300);
  }
  // fetch 网络失败及响应处理异常都无法证明服务端没有写入。
  return true;
};

export const usePubKeyEnrollmentWorkflow = (options: {
  mode: PubKeyEnrollmentMode;
  showName?: boolean;
  effects: PubKeyEnrollmentEffects;
}): PubKeyEnrollmentWorkflow => {
  const state: PubKeyEnrollmentState = reactive(initialState());
  let generation = 0;
  let initialized = false;

  const applyKeys = (result: PubKeyPasskeyKeysResult) => {
    if (result.keys.length > 0) {
      state.keys = result.keys;
      state.keysState = "ready";
      state.keysMessage = "";
      return;
    }

    state.keys = [];
    if (result.status === "loading") {
      state.keysState = "loading";
      state.keysMessage = "正在加载公钥，请稍候。";
      return;
    }
    state.keysState = "error";
    state.keysMessage =
      result.status === "error" ? "公钥暂不可用，请刷新后重试。" : "未找到可用于授权的 GitHub GPG 公钥，请检查配置。";
  };

  const failKeys = (errorMessage: string) => {
    if (state.keys.length > 0) {
      state.keysState = "ready";
      state.keysMessage = `${errorMessage} 可继续使用当前已加载的公钥。`;
      return;
    }
    state.keysState = "error";
    state.keysMessage = errorMessage;
  };

  const checkInlineSession = async (caught: unknown, expectedGeneration: number): Promise<boolean | null> => {
    const unauthorized =
      (caught instanceof PubKeyPasskeyRequestError || caught instanceof PasskeyRequestError) && caught.status === 401;
    if (options.mode === "bootstrap" || !unauthorized || !options.effects.checkSession) return null;

    state.sessionChecking = true;
    try {
      const authenticated = await options.effects.checkSession();
      if (expectedGeneration === generation) state.sessionExpired = !authenticated;
      return authenticated;
    } finally {
      if (expectedGeneration === generation) state.sessionChecking = false;
    }
  };

  const requestKeys = async (refresh: boolean) => {
    if (state.refreshing || state.sessionChecking) return;
    const expectedGeneration = generation;
    state.refreshing = true;
    try {
      const result = await (refresh ? refreshPubKeyPasskeyKeys() : getPubKeyPasskeyKeys());
      if (expectedGeneration !== generation) return;
      applyKeys(result);
    } catch (caught) {
      if (expectedGeneration !== generation) return;
      if (caught instanceof PubKeyPasskeyRequestError && caught.status === 404) {
        state.keys = [];
        state.keysState = "disabled";
        state.keysMessage = "GitHub GPG 授权登记当前不可用，请检查公钥配置。";
      } else {
        const authenticated = await checkInlineSession(caught, expectedGeneration);
        if (expectedGeneration !== generation) return;
        if (authenticated === false) {
          state.keys = [];
          state.keysState = "error";
          state.keysMessage = PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT;
        } else {
          failKeys(keysErrorText(caught));
        }
      }
    } finally {
      if (expectedGeneration === generation) state.refreshing = false;
    }
  };

  const loadKeys = () => requestKeys(false);
  const refreshKeys = () => requestKeys(true);

  const reconcile = async (credentialId: string | null, expectedGeneration: number) => {
    if (state.reconciling || state.enrolled || expectedGeneration !== generation) return;
    state.reconciling = true;
    state.outcome = "uncertain";
    let registered: boolean;
    try {
      registered = await options.effects.refresh(credentialId);
    } catch {
      // A failed reconciliation must not discard the pending credential, proof, or signature.
      return;
    } finally {
      if (expectedGeneration === generation) state.reconciling = false;
    }
    if (expectedGeneration !== generation) return;

    if (!registered) {
      state.outcome = "pending";
      return;
    }

    state.enrolled = true;
    state.outcome = "confirmed";
    state.createError = null;
    state.submitError = null;
    await options.effects.reconciled({
      id: credentialId,
      name: options.showName ? state.passkeyName.trim() : "",
    });
  };

  const createPasskey = async () => {
    if (state.creating || state.submitting || state.enrolled || state.reconciling || state.sessionChecking) return;
    const expectedGeneration = generation;
    state.creating = true;
    state.createError = null;
    state.submitError = null;
    let reconcileNeeded = false;
    try {
      // 点击时重新检测；registerPasskey 也只在此用户手势中调用。
      state.passkeySupported = await supportsPasskeys();
      if (expectedGeneration !== generation) return;
      if (!state.passkeySupported) {
        state.createError = PUBKEY_ENROLLMENT_UNSUPPORTED_TEXT;
        return;
      }

      // attestation 只生成待授权凭据，不写 session，也不代表登记完成。
      const registered = await registerPasskey();
      if (expectedGeneration !== generation) return;
      state.credential = registered;
      state.submission = null;
      state.message = buildPubKeyCredentialProofMessage(uuidv7(), registered);
    } catch (caught) {
      if (expectedGeneration !== generation) return;
      const authenticated = await checkInlineSession(caught, expectedGeneration);
      if (expectedGeneration !== generation) return;
      state.createError =
        authenticated === false ? PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT : createErrorText(caught, options.mode);
      reconcileNeeded = authenticated !== false && shouldReconcileCreate(caught);
    } finally {
      if (expectedGeneration === generation) state.creating = false;
    }

    if (reconcileNeeded) await reconcile(null, expectedGeneration);
  };

  const submit = async (payload: PubKeyClientSubmitPayload) => {
    if (state.submitting || state.creating || state.enrolled || state.reconciling || state.sessionChecking) return;
    if (!state.credential || state.message.length === 0) {
      state.submitError = "请先创建 Passkey，生成待签名消息。";
      return;
    }

    const expectedGeneration = generation;
    const current = state.credential;
    const currentMessage = state.message;
    state.submission = { fingerprint: payload.fingerprint, signature: payload.signature };
    state.submitting = true;
    state.submitError = null;
    let result: PubKeyPasskeyRegisterResponse | null = null;
    let reconcileNeeded = false;
    try {
      result = await registerPubKeyPasskey({
        fingerprint: payload.fingerprint,
        message: currentMessage,
        signature: payload.signature,
        credential: { id: current.id, public_key: current.public_key },
        metadata: current.metadata,
      });
    } catch (caught) {
      if (expectedGeneration !== generation) return;
      const authenticated = await checkInlineSession(caught, expectedGeneration);
      if (expectedGeneration !== generation) return;
      state.submitError =
        authenticated === false
          ? PUBKEY_ENROLLMENT_SESSION_EXPIRED_TEXT
          : caught instanceof PubKeyPasskeyRequestError
            ? submitErrorText(caught.status)
            : "网络错误，授权登记结果未确认；当前 Passkey 与签名消息会保留，请等待配置核对完成。";
      reconcileNeeded = authenticated !== false && shouldReconcileSubmit(caught);
    } finally {
      if (expectedGeneration === generation) state.submitting = false;
    }
    if (expectedGeneration !== generation) return;

    if (result) {
      // 只有服务端确认 registered 后才运行宿主效果；credential/message 失败时均保留。
      state.enrolled = true;
      state.outcome = "confirmed";
      await options.effects.enrolled({
        id: result.id,
        name: options.showName ? state.passkeyName.trim() : "",
      });
      return;
    }

    if (reconcileNeeded) await reconcile(current.id, expectedGeneration);
  };

  const detectSupport = async (expectedGeneration: number) => {
    try {
      const supported = await supportsPasskeys();
      if (expectedGeneration === generation) state.passkeySupported = supported;
    } catch {
      if (expectedGeneration === generation) state.passkeySupported = false;
    }
  };

  const initialize = async () => {
    if (initialized) return;
    initialized = true;
    const expectedGeneration = generation;
    await Promise.all([detectSupport(expectedGeneration), loadKeys()]);
  };

  const reset = () => {
    generation += 1;
    initialized = false;
    Object.assign(state, initialState());
  };

  return { state, initialize, reset, loadKeys, refreshKeys, createPasskey, submit };
};
