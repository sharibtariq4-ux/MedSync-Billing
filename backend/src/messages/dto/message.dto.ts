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
