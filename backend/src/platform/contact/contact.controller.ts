// API › Platform › contact · HTTP routes (controller) · used by: public website (contact form)
// What it does: Questions, contact messages and demo requests from the public website.
import { Body, Controller, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Request } from "express";
import { ContactService } from "./contact.service";
import { CreateContactMessageDto } from "./dto/create-contact-message.dto";

/** Questions, contact messages and demo requests from the public website. */
@Controller("contact")
export class ContactController {
  constructor(private readonly contact: ContactService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 10 * 60_000 } })
  async create(@Body() dto: CreateContactMessageDto, @Req() request: Request) {
    await this.contact.receive(dto, request.ip, request.headers["user-agent"]);
    return { received: true };
  }
}
