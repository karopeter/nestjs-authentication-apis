import { Controller, Get, Patch, UseGuards } from '@nestjs/common';
// import { AuthGuard } from '@nestjs/passport';
// import type { Request } from 'express';
import { JwtGuard } from '../auth/guard/jwt.guard.js';
import { GetUser } from '../auth/decorator/get-user.decorator.js';
import type { User } from '../generated/prisma/client.js';

@Controller('users')
export class UserController {
 // /users/me
 @UseGuards(JwtGuard)
 @Get('me')
 getMe(
   @GetUser() user: User
 ) {
   return user;
 }

 @Patch()
 editUser() {
      
 }
}
