import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { RolesGuard } from '../../common/roles.guard';
import { RequestUser, SearchService } from './search.service';

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('search')
export class SearchController {
  constructor(private readonly svc: SearchService) {}

  /** Global search for the dashboard top bar. Any authenticated role. */
  @Get()
  search(@Query('q') q: string, @Req() req: any) {
    return this.svc.search(req.user as RequestUser, q ?? '');
  }
}
