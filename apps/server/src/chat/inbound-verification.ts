/**
 * IM 入站回调验签（openspec-chat-bridge.md · P0 安全）
 *
 * POST /chat/webhook/:channel 会用本机真实 CLI agent 改文件，因此入站必须先证明
 * 「这条回调确实是平台发的」。各平台的凭据与算法不同：
 * - Slack: X-Slack-Signature = "v0=" + HMAC-SHA256(signingSecret, `v0:${ts}:${body}`)，±5min 防重放
 * - 钉钉: sign = base64(HMAC-SHA256(appSecret, `${timestamp}\n${appSecret}`))，±1h 防重放
 * - 飞书: 事件订阅 body 里的 verification token（v1 顶层 / v2 header.token）
 * - 企微: msg_signature = sha1(sort(token, timestamp, nonce, encrypt).join(""))
 *
 * 不变量：
 * I1: 验签只用原始请求体字节，绝不重新序列化 JSON（转义差异会让 HMAC 失配）
 * I2: 密钥比较用 timingSafeEqual，长度不同直接判负
 * I3: 未登记的平台没有验签器 → fail closed（inbound_verification_unsupported）
 *
 * 已知边界：企微回调正文是 AES 加密 XML，这里只做签名校验、不解密，
 * 因此企微入站在解析层仍会被忽略（不驱动 agent），但伪造者拿不到 200。
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Slack 官方时间窗：±300s */
export const SLACK_REPLAY_WINDOW_SECONDS = 300;
/** 钉钉官方时间窗：±3600s */
export const DINGTALK_REPLAY_WINDOW_SECONDS = 3_600;

export interface InboundVerificationRequest {
  /** 原始请求体（验签必须用原文，见 I1） */
  rawBody: string;
  /** 小写 header 名 → 值 */
  headers: Record<string, string>;
  /** query 参数（企微把签名参数放在 query） */
  query: URLSearchParams;
  /** 已解析的 JSON body；非 JSON（企微 XML）为 undefined */
  json: unknown;
  /** 平台配置的入站密钥（signingSecret / verificationToken / appSecret / callback token） */
  secret: string;
  /** 注入的当前秒级时间戳（测试用） */
  nowSeconds?: number;
}

export type InboundVerification = { ok: true } | { ok: false; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** I2: 定长时间比较；长度不同无从比较，直接判负 */
function safeEqual(expected: string, supplied: string): boolean {
  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  if (expectedBytes.byteLength !== suppliedBytes.byteLength) return false;
  return timingSafeEqual(expectedBytes, suppliedBytes);
}

function nowSeconds(request: InboundVerificationRequest): number {
  return request.nowSeconds ?? Math.floor(Date.now() / 1000);
}

/** 从扁平 XML 中取标签文本（支持 CDATA） */
export function extractXmlText(xml: string, tag: string): string {
  const pattern = new RegExp(`<${tag}>(?:\\s*<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>\\s*)?</${tag}>`, "i");
  const match = xml.match(pattern);
  return match ? match[1]!.trim() : "";
}

/** Slack Events API：X-Slack-Signature + X-Slack-Request-Timestamp */
export function verifySlackInbound(request: InboundVerificationRequest): InboundVerification {
  const timestamp = request.headers["x-slack-request-timestamp"] ?? "";
  const signature = request.headers["x-slack-signature"] ?? "";
  if (!timestamp || !signature) return { ok: false, reason: "missing_slack_signature_headers" };
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return { ok: false, reason: "invalid_slack_request_timestamp" };
  if (Math.abs(nowSeconds(request) - seconds) > SLACK_REPLAY_WINDOW_SECONDS) {
    return { ok: false, reason: "slack_timestamp_out_of_window" };
  }
  const baseString = `v0:${timestamp}:${request.rawBody}`;
  const expected = `v0=${createHmac("sha256", request.secret).update(baseString).digest("hex")}`;
  return safeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "slack_signature_mismatch" };
}

/** 钉钉机器人回调：timestamp + sign 请求头 */
export function verifyDingtalkInbound(request: InboundVerificationRequest): InboundVerification {
  const timestamp = request.headers["timestamp"] ?? "";
  const signature = request.headers["sign"] ?? "";
  if (!timestamp || !signature) return { ok: false, reason: "missing_dingtalk_signature_headers" };
  const millis = Number(timestamp);
  if (!Number.isFinite(millis)) return { ok: false, reason: "invalid_dingtalk_timestamp" };
  if (Math.abs(nowSeconds(request) * 1000 - millis) > DINGTALK_REPLAY_WINDOW_SECONDS * 1000) {
    return { ok: false, reason: "dingtalk_timestamp_out_of_window" };
  }
  const expected = createHmac("sha256", request.secret).update(`${timestamp}\n${request.secret}`).digest("base64");
  return safeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "dingtalk_signature_mismatch" };
}

/** 读取飞书事件订阅的 verification token（v2 在 header.token，v1 在顶层 token） */
export function readFeishuVerificationToken(json: unknown): string {
  if (!isRecord(json)) return "";
  const headerToken = isRecord(json.header) ? readString(json.header.token) : "";
  return headerToken || readString(json.token);
}

/** 飞书：verification token 比对（未开启事件加密时的官方默认校验） */
export function verifyFeishuInbound(request: InboundVerificationRequest): InboundVerification {
  const token = readFeishuVerificationToken(request.json);
  if (!token) return { ok: false, reason: "missing_feishu_verification_token" };
  return safeEqual(request.secret, token) ? { ok: true } : { ok: false, reason: "feishu_token_mismatch" };
}

/** 企微：msg_signature = sha1(sort(token, timestamp, nonce, encrypt)) */
export function verifyWecomInbound(request: InboundVerificationRequest): InboundVerification {
  const body = request.rawBody;
  const timestamp = request.query.get("timestamp") || extractXmlText(body, "TimeStamp");
  const nonce = request.query.get("nonce") || extractXmlText(body, "Nonce");
  const signature = request.query.get("msg_signature") || extractXmlText(body, "MsgSignature");
  const encrypt = extractXmlText(body, "Encrypt");
  if (!timestamp || !nonce || !signature || !encrypt) {
    return { ok: false, reason: "missing_wecom_crypto_parameters" };
  }
  const expected = createHash("sha1").update([request.secret, timestamp, nonce, encrypt].sort().join("")).digest("hex");
  return safeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "wecom_signature_mismatch" };
}

const VERIFIERS: Record<string, (request: InboundVerificationRequest) => InboundVerification> = {
  slack: verifySlackInbound,
  dingtalk: verifyDingtalkInbound,
  feishu: verifyFeishuInbound,
  wecom: verifyWecomInbound,
};

/** 该平台是否有入站验签实现 */
export function supportsInboundVerification(channelId: string): boolean {
  return Object.hasOwn(VERIFIERS, channelId);
}

/** I3: 无验签器的平台一律拒绝入站 */
export function verifyInbound(
  channelId: string,
  request: InboundVerificationRequest,
): InboundVerification {
  const verifier = VERIFIERS[channelId];
  if (!verifier) return { ok: false, reason: "inbound_verification_unsupported" };
  return verifier(request);
}
