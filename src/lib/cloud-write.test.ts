import { describe, expect, it, vi } from "vitest";
import { CloudOutcomeUnknownError, sendCloudWrite } from "./cloud-write";

function makeWriteRequest(key = "key-1", actor = "1"): Request {
  return new Request("https://bokli.test/api/cloud-v1/expenses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": key,
      "X-Bokli-Actor-Id": actor,
    },
    body: JSON.stringify({ month: "2026-06", type: "rental", amountSen: 1200, note: null }),
  });
}

describe("sendCloudWrite", () => {
  it("attaches X-Bokli-Api-Generation and returns 2xx responses directly", async () => {
    const fetchMock = vi.fn(async (req: RequestInfo | URL) => {
      const r = req as Request;
      expect(r.headers.get("X-Bokli-Api-Generation")).toBe("cloud-v1");
      return Response.json({ expense: { id: 1 }, merged: false, alreadySaved: false }, { status: 201 });
    });

    const res = await sendCloudWrite(makeWriteRequest(), fetchMock);
    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("resolves committed result via operations/status after a 503 without retrying", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ code: "outcomeUnknown" }, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({
          saved: true,
          status: 200,
          result: { expense: { id: 7, amountSen: 1200 }, merged: false, alreadySaved: true },
        }),
      );

    const res = await sendCloudWrite(makeWriteRequest("k-committed"), fetchMock);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ alreadySaved: true, expense: { id: 7 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries once with the same key when operations/status reports saved: false", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("network reset"))
      .mockResolvedValueOnce(Response.json({ saved: false }))
      .mockResolvedValueOnce(
        Response.json({ expense: { id: 9, amountSen: 1200 }, merged: false, alreadySaved: false }, { status: 201 }),
      );

    const res = await sendCloudWrite(makeWriteRequest("k-retry"), fetchMock);
    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("throws CloudOutcomeUnknownError when status lookup fails", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockRejectedValueOnce(new Error("offline"));

    await expect(sendCloudWrite(makeWriteRequest("k-lost"), fetchMock)).rejects.toBeInstanceOf(
      CloudOutcomeUnknownError,
    );
  });
});
