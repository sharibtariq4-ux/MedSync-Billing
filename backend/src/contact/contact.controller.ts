import { Body, Controller, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { CreateContactMessageDto } from "./dto/create-contact-message.dto";

/**
 * Public website contact form. Messages are stored so none are lost; forwarding
 * to an inbox is added with the mail service.
 */
@Controller("contact")
export class ContactController {
  constructor(private readonly prisma: PrismaService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async create(@Body() dto: CreateContactMessageDto, @Req() request: Request) {
    await this.prisma.contactMessage.create({
      data: {
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"]?.slice(0, 300),
      },
    });
    return { received: true };
  }
}
