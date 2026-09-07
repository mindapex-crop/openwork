/**
 * inbound-verification 测试 — 四平台入站验签
 *
 * 每个平台一个已知答案向量（期望值由独立脚本按平台公开算法算出，不是从被测实现里取的），
 * 加上「换密钥 / 改正文 / 缺头 / 时间窗外」四类拒绝路径。
 */
import { describe, expect, test } from "bun:test";
import {
  extractXmlText,
  readFeishuVerificationToken,
  supportsInboundVerification,
  verifyDingtalkInbound,
  verifyFeishuInbound,
  verifyInbound,
  verifySlackInbound,
  verifyWecomInbound,
  type InboundVerificationRequest,
} from "./inbound-verification.js";

const NOW_SECONDS = 1_750_000_100;

const SLACK_SECRET = "slack_signing_secret_0123456789";
const SLACK_TIMESTAMP = "1750000000";
const SLACK_BODY =
  '{"type":"event_callback","event":{"type":"message","channel":"C1","user":"U1","text":"<@BOT> deploy","ts":"1750000000.000100"}}';
/** 独立按 Slack 文档算法算出：v0= + HMAC-SHA256(secret, `v0:${ts}:${body}`) */
const SLACK_SIGNATURE = "v0=5ab6ae0cc5f9f7e32e16ab61f65c68aa7a98d12fbc2be634ff1aa4c8ac02b114";

const DINGTALK_SECRET = "dingtalk_app_secret_0123456789";
const DINGTALK_TIMESTAMP = "1750000000000";
/** 独立按钉钉文档算法算出：base64(HMAC-SHA256(secret, `${ts}\n${secret}`)) */
const DINGTALK_SIGNATURE = "yaaZSfewI9ZCJ15YSgwMGmSbyDgTfL7q94pToo9sqts=";

const WECOM_TOKEN = "wecom_callback_token";
const WECOM_TIMESTAMP = "1750000000";
const WECOM_NONCE = "abc123nonce";
const WECOM_ENCRYPT = "flying-encrypt-sample";
/** 独立按企微文档算法算出：sha1(sort(token, ts, nonce, encrypt).join("")) */
const WECOM_SIGNATURE = "48a484f1fc3f5e16fca09cae6a01f1f29572b3a8";

function request(overrides: Partial<InboundVerificationRequest>): InboundVerificationRequest {
  return {
    rawBody: "",
    headers: {},
    query: new URLSearchParams(),
    json: undefined,
    secret: "",
    nowSeconds: NOW_SECONDS,
    ...overrides,
  };
}

function slackRequest(overrides: Partial<InboundVerificationRequest>): InboundVerificationRequest {
  return request({
    rawBody: SLACK_BODY,
    secret: SLACK_SECRET,
    headers: {
      "x-slack-request-timestamp": SLACK_TIMESTAMP,
      "x-slack-signature": SLACK_SIGNATURE,
    },
    json: JSON.parse(SLACK_BODY),
    ...overrides,
  });
}

describe("verifySlackInbound", () => {
  test("accepts a correctly signed request", () => {
    expect(verifySlackInbound(slackRequest({}))).toEqual({ ok: true });
  });

  test("rejects a wrong signing secret", () => {
    expect(verifySlackInbound(slackRequest({ secret: "other_secret" }))).toEqual({
      ok: false,
      reason: "slack_signature_mismatch",
    });
  });

  test("rejects a tampered body even with a valid-looking signature", () => {
    expect(
      verifySlackInbound(slackRequest({ rawBody: SLACK_BODY.replace("deploy", "rm -rf /") })),
    ).toEqual({ ok: false, reason: "slack_signature_mismatch" });
  });

  test("rejects when signature headers are missing", () => {
    expect(verifySlackInbound(slackRequest({ headers: {} }))).toEqual({
      ok: false,
      reason: "missing_slack_signature_headers",
    });
  });

  test("rejects a replay outside the ±300s window", () => {
    expect(verifySlackInbound(slackRequest({ nowSeconds: NOW_SECONDS + 600 }))).toEqual({
      ok: false,
      reason: "slack_timestamp_out_of_window",
    });
  });

  test("rejects a non-numeric timestamp", () => {
    expect(
      verifySlackInbound(slackRequest({ headers: { "x-slack-request-timestamp": "soon", "x-slack-signature": "v0=x" } })),
    ).toEqual({ ok: false, reason: "invalid_slack_request_timestamp" });
  });
});

describe("verifyDingtalkInbound", () => {
  function dingtalkRequest(overrides: Partial<InboundVerificationRequest> = {}) {
    return request({
      rawBody: '{"msgtype":"text","text":{"content":"@bot 部署"},"msgId":"m1","conversationId":"cid","senderId":"u1"}',
      secret: DINGTALK_SECRET,
      headers: { timestamp: DINGTALK_TIMESTAMP, sign: DINGTALK_SIGNATURE },
      ...overrides,
    });
  }

  test("accepts a correctly signed callback", () => {
    expect(verifyDingtalkInbound(dingtalkRequest())).toEqual({ ok: true });
  });

  test("rejects a wrong app secret", () => {
    expect(verifyDingtalkInbound(dingtalkRequest({ secret: "other" }))).toEqual({
      ok: false,
      reason: "dingtalk_signature_mismatch",
    });
  });

  test("rejects missing headers", () => {
    expect(verifyDingtalkInbound(dingtalkRequest({ headers: { timestamp: DINGTALK_TIMESTAMP } }))).toEqual({
      ok: false,
      reason: "missing_dingtalk_signature_headers",
    });
  });

  test("rejects a replay older than one hour", () => {
    expect(verifyDingtalkInbound(dingtalkRequest({ nowSeconds: NOW_SECONDS + 7_200 }))).toEqual({
      ok: false,
      reason: "dingtalk_timestamp_out_of_window",
    });
  });
});

describe("verifyFeishuInbound", () => {
  const TOKEN = "feishu_verification_token";

  test("accepts a v2 event whose header.token matches", () => {
    expect(
      verifyFeishuInbound(
        request({
          secret: TOKEN,
          json: { header: { token: TOKEN, event_type: "im.message.receive_v1" }, event: {} },
        }),
      ),
    ).toEqual({ ok: true });
  });

  test("accepts a v1 url_verification whose top-level token matches", () => {
    expect(
      verifyFeishuInbound(request({ secret: TOKEN, json: { type: "url_verification", token: TOKEN, challenge: "ch" } })),
    ).toEqual({ ok: true });
  });

  test("rejects a foreign token", () => {
    expect(
      verifyFeishuInbound(request({ secret: TOKEN, json: { header: { token: "attacker_token" } } })),
    ).toEqual({ ok: false, reason: "feishu_token_mismatch" });
  });

  test("rejects a payload carrying no token at all", () => {
    expect(verifyFeishuInbound(request({ secret: TOKEN, json: { header: {} } }))).toEqual({
      ok: false,
      reason: "missing_feishu_verification_token",
    });
  });

  test("readFeishuVerificationToken prefers header.token and tolerates junk", () => {
    expect(readFeishuVerificationToken({ header: { token: "h" }, token: "t" })).toBe("h");
    expect(readFeishuVerificationToken({ token: "t" })).toBe("t");
    expect(readFeishuVerificationToken("not-an-object")).toBe("");
  });
});

describe("verifyWecomInbound", () => {
  function xmlBody(encrypt: string) {
    return `<xml><AppId>corp</AppId><Encrypt><![CDATA[${encrypt}]]></Encrypt></xml>`;
  }

  test("accepts a signature over the query params and the encrypted body", () => {
    expect(
      verifyWecomInbound(
        request({
          rawBody: xmlBody(WECOM_ENCRYPT),
          secret: WECOM_TOKEN,
          query: new URLSearchParams({
            msg_signature: WECOM_SIGNATURE,
            timestamp: WECOM_TIMESTAMP,
            nonce: WECOM_NONCE,
          }),
        }),
      ),
    ).toEqual({ ok: true });
  });

  test("accepts params embedded in the XML body", () => {
    expect(
      verifyWecomInbound(
        request({
          rawBody:
            `<xml><MsgSignature>${WECOM_SIGNATURE}</MsgSignature><TimeStamp>${WECOM_TIMESTAMP}</TimeStamp>` +
            `<Nonce>${WECOM_NONCE}</Nonce><Encrypt><![CDATA[${WECOM_ENCRYPT}]]></Encrypt></xml>`,
          secret: WECOM_TOKEN,
        }),
      ),
    ).toEqual({ ok: true });
  });

  test("rejects a forged signature", () => {
    expect(
      verifyWecomInbound(
        request({
          rawBody: xmlBody(WECOM_ENCRYPT),
          secret: WECOM_TOKEN,
          query: new URLSearchParams({ msg_signature: "0".repeat(40), timestamp: WECOM_TIMESTAMP, nonce: WECOM_NONCE }),
        }),
      ),
    ).toEqual({ ok: false, reason: "wecom_signature_mismatch" });
  });

  test("rejects a body without the encrypted element", () => {
    expect(
      verifyWecomInbound(
        request({
          rawBody: "<xml><AppId>corp</AppId></xml>",
          secret: WECOM_TOKEN,
          query: new URLSearchParams({ msg_signature: WECOM_SIGNATURE, timestamp: WECOM_TIMESTAMP, nonce: WECOM_NONCE }),
        }),
      ),
    ).toEqual({ ok: false, reason: "missing_wecom_crypto_parameters" });
  });
});

describe("extractXmlText", () => {
  test("reads CDATA and plain text nodes", () => {
    expect(extractXmlText("<xml><A><![CDATA[one two]]></A></xml>", "A")).toBe("one two");
    expect(extractXmlText("<xml><A>plain</A></xml>", "A")).toBe("plain");
    expect(extractXmlText("<xml><A>x</A></xml>", "B")).toBe("");
  });
});

describe("verifyInbound dispatch", () => {
  test("routes by channel id", () => {
    expect(verifyInbound("slack", slackRequest({}))).toEqual({ ok: true });
    expect(supportsInboundVerification("slack")).toBe(true);
  });

  test("I3: unknown channel fails closed", () => {
    expect(verifyInbound("discord", slackRequest({}))).toEqual({
      ok: false,
      reason: "inbound_verification_unsupported",
    });
    expect(supportsInboundVerification("discord")).toBe(false);
  });
});
