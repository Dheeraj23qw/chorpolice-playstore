import { framePacket, extractFrames } from "./TcpFraming";

describe("TcpFraming", () => {
  it("round-trips multiple frames split across arbitrary chunk boundaries", () => {
    const a = framePacket({ type: "A", n: 1 });
    const b = framePacket({ type: "B", text: "नमस्ते" }); // multi-byte UTF-8
    const stream = Buffer.concat([a, b]);

    let buf = Buffer.alloc(0);
    const out: any[] = [];
    for (let i = 0; i < stream.length; i += 3) {
      buf = Buffer.concat([buf, stream.subarray(i, i + 3)]);
      const [packets, rest] = extractFrames(buf);
      out.push(...packets.map((p) => p.packet));
      buf = rest;
    }
    expect(out).toEqual([{ type: "A", n: 1 }, { type: "B", text: "नमस्ते" }]);
    expect(buf.length).toBe(0);
    expect(extractFrames(stream)[2]).toBe(false);
  });

  it("rejects oversized frames without throwing", () => {
    const header = Buffer.alloc(4);
    header.writeUInt32BE(5_000_000, 0);
    const [packets, rest, overflow] = extractFrames(header);
    expect(packets).toEqual([]);
    expect(rest.length).toBe(0);
    expect(overflow).toBe(true); // BUG-24: caller must close the connection
  });
});
