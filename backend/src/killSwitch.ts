import { LambdaClient, PutFunctionConcurrencyCommand } from "@aws-sdk/client-lambda";

interface ConcurrencyClient {
  send: (command: PutFunctionConcurrencyCommand) => Promise<unknown>;
}

export const createHandler = (client: ConcurrencyClient, functionName: string | undefined) => async () => {
  if (!functionName) throw new Error("Missing Environment Variable: TARGET_FUNCTION_NAME");
  await client.send(
    new PutFunctionConcurrencyCommand({ FunctionName: functionName, ReservedConcurrentExecutions: 0 })
  );
  console.warn(`Kill switch engaged: reserved concurrency of ${functionName} set to 0`);
};

export const handler = createHandler(new LambdaClient({}), process.env.TARGET_FUNCTION_NAME);
