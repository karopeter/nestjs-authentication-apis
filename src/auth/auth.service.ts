import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { AuthDto } from "./dto/auth.dto.js";
import * as argon from 'argon2';
import { Prisma } from "../generated/prisma/client.js";
import { JwtService } from "@nestjs/jwt";


@Injectable({})
export class AuthService {
  constructor(
     private prisma: PrismaService, 
     private jwt: JwtService
   ) {}
  async signup(dto: AuthDto) {
    // generate the password hash 
    const hash = await argon.hash(dto.password);
    // save the new user in the db 
    try {
     const user = await this.prisma.user.create({
       data: { email: dto.email, hash },
       //omit: { hash: true }
     });
     return this.signToken(user.id, user.email);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError && 
        error.code === 'P2002'
      ) {
       throw new ForbiddenException('Credentials taken');
      }
      throw error;
    }
  }

  async signin(dto: AuthDto) {
    // find the user by email
    const user = 
      await this.prisma.user.findUnique({
        where: {
          email: dto.email,
        },
      });
    // If user does not exist throw exception 
    if (!user) 
      throw new ForbiddenException(
        'Credentials incorrect',
      )

    // compare password 
    const pwMatches = await argon.verify(
       user.hash, 
       dto.password,
    );
    // if password incorrect throw exception 
    if (!pwMatches) 
       throw new ForbiddenException(
        'Credential incorrect',
      );

    // Send back the user 
    //const { hash: _hash } = user;
    return this.signToken(user.id, user.email);
  }

  async signToken
     (
      userId: number, 
      email: string
    ): Promise<{access_token: string}> {
    const payload = {
       sub: userId,
       email,
    };

    const secret = process.env.JWT_SECRET;
    
    if (!secret) throw new Error('JWT_SECRET is not set');

    const token = await this.jwt.signAsync(
      payload, {
      expiresIn: '15m',
      secret: secret
     },
    );

    return { 
     access_token: token 
    };
  }
}