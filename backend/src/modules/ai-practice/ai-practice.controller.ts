import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AiPracticeService } from './ai-practice.service';

@UseGuards(AuthGuard('jwt'))
@Controller('practice')
export class AiPracticeController {
  constructor(private readonly svc: AiPracticeService) {}

  // Student: generate a practice exam for a course.
  @Post('courses/:courseId/generate')
  async generate(@Param('courseId') courseId: string, @Req() req: any) {
    return this.svc.generate(courseId, req.user?.userId ?? null);
  }

  // Student: submit answers and get feedback + what to review.
  @Post('grade')
  async grade(
    @Body() body: { examId?: string; answers?: Record<string, string> },
  ) {
    return this.svc.grade(body?.examId ?? '', body?.answers ?? {});
  }
}
