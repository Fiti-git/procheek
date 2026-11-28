import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';
import { SettingsService } from './settings.service';

/**
 * Admin-only integration key management. PRINCIPAL_ADMIN (site owner) only.
 * Secrets are never returned in plaintext — only masked previews.
 */
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(Role.PRINCIPAL_ADMIN)
@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly svc: SettingsService) {}

  @Get('integrations')
  list() {
    return this.svc.adminList();
  }

  @Put('integrations/:key')
  async update(
    @Param('key') key: string,
    @Body() body: { value?: string },
    @Req() req: any,
  ) {
    return this.svc.set(key, body?.value ?? '', req.user?.userId ?? null);
  }
}
