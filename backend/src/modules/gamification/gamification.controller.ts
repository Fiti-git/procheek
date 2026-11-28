import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { GamificationService } from './gamification.service';

@Controller('gamification')
@UseGuards(AuthGuard('jwt'))
export class GamificationController {
  constructor(private readonly svc: GamificationService) {}

  @Get('me')
  me(@Req() req: any) {
    const user = req.user as { userId: string };
    return this.svc.summary(user.userId);
  }

  @Get('calendar')
  calendar(@Req() req: any) {
    const user = req.user as { userId: string };
    return this.svc.calendar(user.userId);
  }
}
