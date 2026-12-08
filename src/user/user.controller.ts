import { Controller, Get, Body, Patch, UseGuards } from '@nestjs/common';
// import { AuthGuard } from '@nestjs/passport';
// import type { Request } from 'express';
import { JwtGuard } from '../auth/guard/jwt.guard.js';
import { GetUser } from '../auth/decorator/get-user.decorator.js';
import type { User } from '../generated/prisma/client.js';
import { EditUserDto } from './dto/edit-user.dto.js';
import { UserService } from './user.service.js';
@UseGuards(JwtGuard)
@Controller('users')
export class UserController {
    constructor(private userService: UserService) {}
 // /users/me
 @Get('me')
 getMe(
   @GetUser() user: User
 ) {
   return user;
 }

 @Patch()
 editUser(
    @GetUser('id')
    userId: number, 
    @Body() dto: EditUserDto) {
    return this.userService.editUser(userId, dto);
  }
}
