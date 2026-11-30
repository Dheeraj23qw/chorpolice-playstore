import { isAuthorizedPoliceGuess } from "./cpGuessAuthorization";

const bindings: Record<string, string> = { "192.168.1.10": "POLICE", "192.168.1.11": "THIEF" };
const resolveSender = (ip: string) => bindings[ip];

describe("SEC-04 isAuthorizedPoliceGuess", () => {
  it("accepts the police seat's own connection", () => {
    expect(isAuthorizedPoliceGuess({ sourceIp: "192.168.1.10", policePlayerId: "POLICE", resolveSender })).toBe(true);
  });

  it("rejects any other connection, whatever the packet claims", () => {
    expect(isAuthorizedPoliceGuess({ sourceIp: "192.168.1.11", policePlayerId: "POLICE", resolveSender })).toBe(false);
  });

  it("rejects unknown connections and rounds without a police seat", () => {
    expect(isAuthorizedPoliceGuess({ sourceIp: "10.0.0.99", policePlayerId: "POLICE", resolveSender })).toBe(false);
    expect(isAuthorizedPoliceGuess({ sourceIp: "192.168.1.10", policePlayerId: undefined, resolveSender })).toBe(false);
  });

  it("allows host-local guesses (host UI / bots have no source connection)", () => {
    expect(isAuthorizedPoliceGuess({ sourceIp: undefined, policePlayerId: "BOT_1", resolveSender })).toBe(true);
  });
});
