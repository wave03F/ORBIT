import { IsString, Length } from 'class-validator';
import { MAX_QR_PAYLOAD_LENGTH } from '../qr-payload.policy';

/**
 * Resolution body: exactly `{ payload: string }` with a non-empty value of at
 * most 2048 characters. The global pipe rejects any additional property with
 * HTTP 400 before the service runs any query (Requirement 10.1.11).
 */
export class QrResolveRequestDto {
  @IsString()
  @Length(1, MAX_QR_PAYLOAD_LENGTH)
  payload!: string;
}
