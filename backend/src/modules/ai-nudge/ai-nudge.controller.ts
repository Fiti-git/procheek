import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AiNudgeService } from './ai-nudge.service';

@UseGuards(AuthGuard('jwt'))
@Controller('nudge')
export class AiNudgeController {
  constructor(private readonly svc: AiNudgeService) {}

  // Student: a personalized motivational nudge for the dashboard.
  @Get('me')
  async me(@Req() req: any) {
    return this.svc.forUser(req.user?.userId);
  }
}
