import { MODES, NETWORK } from "@/constants/Networking";
import { CPMultiplayerContext } from "./types";
import { handlePublicReveal } from "./revealHandlers";
import { handleRoundResult } from "./policeHandlers";
import { handleScoreQuizTurn, handleScoreGuess, handleScoreGuessResult, handleScoreQuizNext } from "./quizHandlers";
import { handleGameEndCompleted } from "./economyHandlers";
import { handleGameEndExit, handlePlayerLeave } from "./sessionHandlers";

export const routePacket = (packet: any, sourceIp: string | undefined, context: CPMultiplayerContext) => {
  const CP = MODES.CHOR_POLICE;
  const _isHost = context.refs.isHostRef.current;

  if (__DEV__) {
    console.log(`📡 [PacketRouter] Incoming packet: ${packet.type} from ${sourceIp || "LOCAL"}`);
  }

  if (!_isHost && sourceIp) {
    // BUG-FIX: previously replaced the ref object itself with a number, so
    // lastHostSignalAtRef.current was never updated.
    (context.refs.lastHostSignalAtRef as { current: number }).current = Date.now();
  }

  switch (packet.type) {
    case CP.ROLE_ASSIGN:
      if (packet.playerId === context.refs.localPlayerIdRef.current) {
        console.log(`🎭 [PacketRouter] 👤 ROLE_ASSIGN received: ${packet.role}`);
        context.dispatch({ type: "session/setMyRole", payload: packet.role });
      }
      break;

    case CP.PUBLIC_REVEAL:
      handlePublicReveal(packet, context);
      break;

    case CP.ROUND_RESULT:
      handleRoundResult(packet, context);
      break;

    case CP.SCORE_QUIZ_TURN:
      handleScoreQuizTurn(packet, context);
      break;

    case CP.SCORE_GUESS:
      if (_isHost) handleScoreGuess(packet, context);
      break;

    case CP.SCORE_GUESS_RESULT:
      handleScoreGuessResult(packet, context);
      break;

    case CP.SCORE_QUIZ_NEXT:
      if (_isHost) handleScoreQuizNext(packet, context);
      break;

    case CP.GAME_END:
      if (packet.reason === "completed") {
        handleGameEndCompleted(packet, context);
      } else {
        handleGameEndExit(packet, context);
      }
      break;

    case NETWORK.PLAYER_LEAVE:
      handlePlayerLeave(packet, context);
      break;

    default:
      // Unknown packet or handled elsewhere
      break;
  }
};
