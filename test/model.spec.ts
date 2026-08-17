/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { APICallError } from "ai";
import { describe, expect, it } from "vitest";
import { formatGatewayError, normalizeModelBaseUrl, resolveGateway, resolveModelApi } from "../src/model";

describe("normalizeModelBaseUrl", () => {
  it("strips a pasted chat completions path", () => {
    expect(normalizeModelBaseUrl("https://api.deepseek.com/chat/completions")).toBe(
      "https://api.deepseek.com/",
    );
  });

  it("keeps a versioned service root", () => {
    expect(normalizeModelBaseUrl("https://api.x.ai/v1")).toBe("https://api.x.ai/v1");
  });
});

describe("resolveGateway", () => {
  it("does not fill in a default base URL or model", () => {
    expect(resolveGateway({})).toMatchObject({
      baseUrl: "",
      modelId: "",
      configured: false,
    });
  });
});

describe("resolveModelApi", () => {
  it("defaults to chat and accepts responses", () => {
    expect(resolveModelApi(undefined)).toBe("chat");
    expect(resolveModelApi("responses")).toBe("responses");
  });
});

describe("formatGatewayError", () => {
  it("keeps HTTP status, URL, and response body instead of a bare Not Found", () => {
    const error = new APICallError({
      message: "Not Found",
      url: "https://api.deepseek.com/chat/completions/responses",
      statusCode: 404,
      requestBodyValues: {},
      responseBody: '{"error":{"message":"Invalid URL"}}',
    });
    const text = formatGatewayError(error, {
      MODEL_BASE_URL: "https://api.deepseek.com/chat/completions",
      MODEL_ID: "deepseek-v4-flash",
    });
    expect(text).toContain("HTTP 404");
    expect(text).toContain("/responses");
    expect(text).toContain("Invalid URL");
    expect(text).toContain("deepseek-v4-flash");
  });
});
