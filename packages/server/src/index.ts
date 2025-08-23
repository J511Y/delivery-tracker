import type * as winston from "winston";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import {
  ApolloServerErrorCode,
  unwrapResolverError,
} from "@apollo/server/errors";
import { typeDefs, resolvers, type AppContext } from "@delivery-tracker/api";
import {
  DefaultCarrierRegistry,
  logger as coreLogger,
} from "@delivery-tracker/core";
import { initLogger } from "./logger";
import express from "express";
import cors from "cors";

const serverRootLogger: winston.Logger = coreLogger.rootLogger.child({
  module: "server",
});

const server = new ApolloServer({
  typeDefs,
  resolvers: resolvers.resolvers,
  formatError: (formattedError, error) => {
    const extensions = formattedError.extensions ?? {};
    switch (extensions.code) {
      case "INTERNAL":
      case "BAD_REQUEST":
      case "NOT_FOUND":
      case ApolloServerErrorCode.INTERNAL_SERVER_ERROR:
        extensions.code = "INTERNAL";
        break;
      case ApolloServerErrorCode.GRAPHQL_PARSE_FAILED:
        extensions.code = "BAD_REQUEST";
        break;
      case ApolloServerErrorCode.GRAPHQL_VALIDATION_FAILED:
        extensions.code = "BAD_REQUEST";
        break;
      case ApolloServerErrorCode.PERSISTED_QUERY_NOT_FOUND:
        extensions.code = "BAD_REQUEST";
        break;
      case ApolloServerErrorCode.PERSISTED_QUERY_NOT_SUPPORTED:
        extensions.code = "BAD_REQUEST";
        break;
      case ApolloServerErrorCode.BAD_USER_INPUT:
        extensions.code = "BAD_REQUEST";
        break;
      case ApolloServerErrorCode.OPERATION_RESOLUTION_FAILURE:
        extensions.code = "BAD_REQUEST";
        break;
      default:
        extensions.code = "INTERNAL";
        break;
    }

    if (extensions.code === "INTERNAL") {
      serverRootLogger.error("internal error response", {
        formattedError,
        error: unwrapResolverError(error),
      });
    }

    return {
      ...formattedError,
      extensions,
      message:
        extensions.code === "INTERNAL"
          ? "Internal error"
          : formattedError.message,
    };
  },
});

// Vercel 서버리스 환경을 위한 전역 변수
let carrierRegistry: DefaultCarrierRegistry | null = null;

// 서버리스 함수 핸들러
async function createHandler() {
  // 초기화가 안되어 있으면 수행
  if (!carrierRegistry) {
    carrierRegistry = new DefaultCarrierRegistry();
    await carrierRegistry.init();
    initLogger();
  }

  const app = express();
  
  // CORS 및 JSON 파싱 미들웨어 설정
  app.use(cors());
  app.use(express.json());

  // Apollo Server 시작
  await server.start();

  // GraphQL 엔드포인트 설정
  app.use(
    "/",
    expressMiddleware(server, {
      context: async ({ req, res }) => {
        const appContext: AppContext = {
          carrierRegistry: carrierRegistry!,
        };
        return { appContext };
      },
    })
  );

  return app;
}

// Vercel 서버리스 함수로 export
export default async function handler(req: any, res: any) {
  const app = await createHandler();
  return app(req, res);
}
