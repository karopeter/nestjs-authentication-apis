import { 
  createParamDecorator,
  type ExecutionContext,
 } from "@nestjs/common";
import type { User } from "../../generated/prisma/client.js";

 export const GetUser = createParamDecorator(
    (data: keyof User | undefined, ctx: ExecutionContext) => {
      const request = ctx 
         .switchToHttp()
         .getRequest<{ user: User }>();
      return request.user;
    },
 );