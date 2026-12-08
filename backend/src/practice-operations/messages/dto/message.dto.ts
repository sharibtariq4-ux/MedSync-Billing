// API › Practice operations › messages · request shapes (DTO) · used by: Patient and staff (secure messages)
// What it does: The checked shapes of request bodies for the messages routes; bad input is rejected before it reaches a service.
import { MessageCategory, ThreadStatus } from "@prisma/client";
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class CreateThreadDto {
  /** Staff only; patients always message about themselves. */
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
  @IsIn(Object.values(MessageCategory)) category!: MessageCategory;
  @IsString() @MinLength(3) @MaxLength(120) subject!: string;
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}

export class ReplyDto {
  @IsString() @MinLength(1) @MaxLength(5000) body!: string;
}

export class UpdateThreadDto {
  @IsOptional() @IsIn(Object.values(ThreadStatus)) status?: ThreadStatus;
  @IsOptional() @IsIn(Object.values(MessageCategory)) category?: MessageCategory;
}

export class ListThreadsDto {
  @IsOptional() @IsString() @MaxLength(40) after?: string;
  @IsOptional() @IsIn(Object.values(ThreadStatus)) status?: ThreadStatus;
  @IsOptional() @IsString() @MaxLength(40) patientId?: string;
}
