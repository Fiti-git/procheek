import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AiCoachService } from './ai-coach.service';

@Controller('ai-coach')
@UseGuards(AuthGuard('jwt'))
export class AiCoachController {
  constructor(private readonly svc: AiCoachService) {}

  // Student-facing availability probe. The lesson UI calls this before
  // showing the Coach, so an admin-disabled Coach (or an exhausted daily
  // quota) is hidden instead of failing on the first message.
  @Get('availability')
  availability(@Req() req: any) {
    const user = req.user as { userId: string };
    return this.svc.availability(user.userId);
  }

  @Get('modules/:id/history')
  history(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: any) {
    const user = req.user as { userId: string };
    return this.svc.history(user.userId, id);
  }

  @Post('modules/:id/message')
  send(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { message: string },
    @Req() req: any,
  ) {
    const user = req.user as { userId: string };
    return this.svc.send({
      userId: user.userId,
      moduleId: id,
      message: body?.message ?? '',
    });
  }
}
