import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AiStudyPlanService } from './ai-study-plan.service';

@UseGuards(AuthGuard('jwt'))
@Controller('study-plan')
export class AiStudyPlanController {
  constructor(private readonly svc: AiStudyPlanService) {}

  // Student: a sequenced plan of what to do next across their courses.
  @Get('me')
  async me(@Req() req: any) {
    return this.svc.forUser(req.user?.userId);
  }
}
