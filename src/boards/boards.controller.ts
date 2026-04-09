import {
  Controller, Get, Post, Body, Patch, Param, Delete, Query,
} from '@nestjs/common';
import { BoardsService } from './boards.service';
import { CreateBoardDto } from './dto/create-board.dto';
import { UpdateBoardDto } from './dto/update-board.dto';
import { QueryBoardDto } from './dto/query-board.dto';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { Role } from 'src/auth/enums/role.enum';
import { Authorization } from 'src/auth/decorators/authorization.decorator';

@ApiTags('boards')
@Controller('Boards')
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}

  @Get()
  findAll(@Query() query: QueryBoardDto) {
    return this.boardsService.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id') id: number) {
    return this.boardsService.findOne(id);
  }

  @Authorization()
  @Roles(Role.ADMIN)
  @Post()
  create(@Body() dto: CreateBoardDto) {
    return this.boardsService.create(dto);
  }

  @Authorization()
  @Roles(Role.ADMIN)
  @Patch(':id')
  update(@Param('id') id: number, @Body() dto: UpdateBoardDto) {
    return this.boardsService.update(id, dto);
  }

  @Authorization()
  @Roles(Role.ADMIN)
  @Delete(':id')
  remove(@Param('id') id: number) {
    return this.boardsService.remove(id);
  }
}