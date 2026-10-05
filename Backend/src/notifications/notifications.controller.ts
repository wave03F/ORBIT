import { Controller, Get, HttpCode, HttpStatus, Param, Patch, Query } from '@nestjs/common';
import { AuthPrincipal } from '../common/contracts/request-context';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { NotificationService } from './notification.service';
import { NotificationIdParamDto, NotificationListQueryDto } from './dto/notification.dto';

/**
 * Authenticated notification routes (Requirements 6.2.12–6.2.26). Every
 * operation is scoped to the authenticated user; no delete route is exposed.
 * `read-all` is declared before the parameterized route so it is not captured
 * as a notification identifier.
 */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(@CurrentUser() principal: AuthPrincipal, @Query() query: NotificationListQueryDto) {
    return this.notifications.list(principal.userId, query);
  }

  @Get('unread-count')
  @HttpCode(HttpStatus.OK)
  async unreadCount(@CurrentUser() principal: AuthPrincipal) {
    return this.notifications.unreadCount(principal.userId);
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(@CurrentUser() principal: AuthPrincipal) {
    return this.notifications.markAllRead(principal.userId);
  }

  @Patch(':notificationId/read')
  @HttpCode(HttpStatus.OK)
  async markRead(@CurrentUser() principal: AuthPrincipal, @Param() params: NotificationIdParamDto) {
    return this.notifications.markRead(principal.userId, params.notificationId);
  }
}
