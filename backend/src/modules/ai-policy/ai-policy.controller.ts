import { Body, Controller, Get, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';
import { AiPolicyService, AiPolicy } from './ai-policy.service';
import { AiUsageService } from './ai-usage.service';

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(Role.PRINCIPAL_ADMIN)
@Controller('admin/ai-policy')
export class AiPolicyController {
  constructor(
    private readonly policy: AiPolicyService,
    private readonly usage: AiUsageService,
  ) {}

  @Get()
  async get() {
    return this.policy.get();
  }

  @Put()
  async update(@Body() body: Partial<AiPolicy>, @Req() req: any) {
    return this.policy.set(body ?? {}, req.user?.userId ?? null);
  }

  @Get('usage')
  async usageLog(@Query('limit') limit?: string) {
    const [recent, stats, spend] = await Promise.all([
      this.usage.recent(limit ? Number(limit) : 100),
      this.usage.stats(),
      this.usage.monthlySpend(),
    ]);
    return { stats, spend, recent };
  }
}
