import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
    password: z.string().min(1).max(1024),
  })
  .strict();

const closedLoginSchema = { name: 'LoginDto', additionalProperties: false };

@ApiSchema(closedLoginSchema)
export class LoginDto {
  @ApiProperty({ type: String, format: 'email', maxLength: 254 }) email!: string;
  @ApiProperty({ type: String, format: 'password', minLength: 1, maxLength: 1024 }) password!: string;
}
export class TokenPairDto {
  @ApiProperty({ type: String, enum: ['Bearer'] }) tokenType!: 'Bearer';
  @ApiProperty({ type: String }) accessToken!: string;
  @ApiProperty({ type: Number, enum: [900] }) expiresIn!: 900;
  @ApiProperty({ type: String }) refreshToken!: string;
  @ApiProperty({ type: String, format: 'date-time' }) refreshExpiresAt!: string;
}
export class CurrentIdentityDto {
  @ApiProperty({ type: String, format: 'uuid' }) userId!: string;
  @ApiProperty({ type: String, format: 'uuid' }) workspaceId!: string;
}
