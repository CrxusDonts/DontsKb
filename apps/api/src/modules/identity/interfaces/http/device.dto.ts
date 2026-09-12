import { ApiProperty, ApiSchema } from '@nestjs/swagger';
import { z } from 'zod';

const deviceCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'deviceCode must be 43 base64url characters');
const userCodeInput = z.string().trim().min(8).max(16);

export const deviceAuthorizeSchema = z
  .object({
    displayName: z.string().min(1).max(100),
  })
  .strict();
export const deviceTokenSchema = z
  .object({
    deviceCode: deviceCodeSchema,
  })
  .strict();
export const deviceInspectSchema = z
  .object({
    userCode: userCodeInput,
  })
  .strict();
export const deviceDecisionSchema = z
  .object({
    userCode: userCodeInput,
    decision: z.enum(['allow', 'deny']),
  })
  .strict();

const closedDeviceSchema = { additionalProperties: false } as const;

@ApiSchema({ name: 'DeviceAuthorizeDto', ...closedDeviceSchema })
export class DeviceAuthorizeDto {
  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: 100,
    description: 'Untrusted CLI self-reported name shown on the confirmation page.',
  })
  displayName!: string;
}

@ApiSchema({ name: 'DeviceTokenDto', ...closedDeviceSchema })
export class DeviceTokenDto {
  @ApiProperty({ type: String, description: 'Opaque device code returned by /auth/device/authorize.' })
  deviceCode!: string;
}

@ApiSchema({ name: 'DeviceInspectDto', ...closedDeviceSchema })
export class DeviceInspectDto {
  @ApiProperty({ type: String, example: 'ABCD-2345' }) userCode!: string;
}

@ApiSchema({ name: 'DeviceDecisionDto', ...closedDeviceSchema })
export class DeviceDecisionDto {
  @ApiProperty({ type: String, example: 'ABCD-2345' }) userCode!: string;
  @ApiProperty({ type: String, enum: ['allow', 'deny'] }) decision!: 'allow' | 'deny';
}

@ApiSchema({ name: 'DeviceAuthorizationResponseDto', ...closedDeviceSchema })
export class DeviceAuthorizationResponseDto {
  @ApiProperty({ type: String }) deviceCode!: string;
  @ApiProperty({ type: String, example: 'ABCD-2345' }) userCode!: string;
  @ApiProperty({ type: String, format: 'uri' }) verificationUri!: string;
  @ApiProperty({ type: String, format: 'uri' }) verificationUriComplete!: string;
  @ApiProperty({ type: Number }) expiresIn!: number;
  @ApiProperty({ type: Number }) interval!: number;
}

@ApiSchema({ name: 'DeviceInspectionResponseDto', ...closedDeviceSchema })
export class DeviceInspectionResponseDto {
  @ApiProperty({ type: String }) displayName!: string;
  @ApiProperty({ type: String, enum: ['pending', 'approved', 'denied', 'consumed'] }) status!:
    | 'pending'
    | 'approved'
    | 'denied'
    | 'consumed';
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
}

@ApiSchema({ name: 'DeviceDecisionResponseDto', ...closedDeviceSchema })
export class DeviceDecisionResponseDto {
  @ApiProperty({ type: String, enum: ['approved', 'denied'] }) status!: 'approved' | 'denied';
}

@ApiSchema({ name: 'DeviceSessionDto', ...closedDeviceSchema })
export class DeviceSessionDto {
  @ApiProperty({ type: String, format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true }) clientName!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) revokedAt!: string | null;
}

@ApiSchema({ name: 'DeviceSessionListDto', ...closedDeviceSchema })
export class DeviceSessionListDto {
  @ApiProperty({ type: DeviceSessionDto, isArray: true }) items!: DeviceSessionDto[];
}
