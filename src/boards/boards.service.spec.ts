import { Test, TestingModule } from '@nestjs/testing';
import { BoardsService } from './boards.service';
import { PrismaService } from 'src/prisma/prisma.service';

// Мок PrismaService — реальная БД не нужна
jest.mock('src/prisma/prisma.service', () => {
  return {
    PrismaService: jest.fn().mockImplementation(() => ({
      board: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
    })),
  };
});

describe('BoardsService', () => {
  let service: BoardsService;
  let prisma: PrismaService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [BoardsService, PrismaService],
    }).compile();

    service = module.get<BoardsService>(BoardsService);
    prisma = module.get<PrismaService>(PrismaService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ─────────────────────────────────────────────
  // Сервис создан
  // ─────────────────────────────────────────────
  it('должен быть определён', () => {
    expect(service).toBeDefined();
  });

  // ─────────────────────────────────────────────
  // create()
  // ─────────────────────────────────────────────
  describe('create()', () => {
    it('должен создать доску', async () => {
      // Arrange
      const dto = { title: 'Новая доска' };
      const mockBoard = { id: 1, title: 'Новая доска', createdAt: new Date() };
      (prisma.board.create as jest.Mock).mockResolvedValue(mockBoard);

      // Act
      const result = await service.create(dto);

      // Assert
      expect(prisma.board.create).toHaveBeenCalledWith({ data: dto });
      expect(result.title).toBe('Новая доска');
    });
  });

  // ─────────────────────────────────────────────
  // findAll()
  // ─────────────────────────────────────────────
  describe('findAll()', () => {
    it('должен вернуть страничный список досок', async () => {
      // Arrange
      const mockBoards = [
        { id: 1, title: 'Доска 1', createdAt: new Date(), _count: { tasks: 2 } },
        { id: 2, title: 'Доска 2', createdAt: new Date(), _count: { tasks: 0 } },
      ];
      (prisma.board.findMany as jest.Mock).mockResolvedValue(mockBoards);
      (prisma.board.count as jest.Mock).mockResolvedValue(2);

      // Act
      const result = await service.findAll({ page: 1, limit: 10 });

      // Assert
      expect(prisma.board.findMany).toHaveBeenCalled();
      expect(prisma.board.count).toHaveBeenCalled();
      expect(result.data.length).toBe(2);
      expect(result.meta.total).toBe(2);
      expect(result.meta.page).toBe(1);
      expect(result.meta.totalPages).toBe(1);
    });

    it('должен фильтровать по title', async () => {
      // Arrange
      const mockBoards = [
        { id: 1, title: 'Тестовая доска', createdAt: new Date(), _count: { tasks: 0 } },
      ];
      (prisma.board.findMany as jest.Mock).mockResolvedValue(mockBoards);
      (prisma.board.count as jest.Mock).mockResolvedValue(1);

      // Act
      const result = await service.findAll({ page: 1, limit: 10, title: 'Тестовая' });

      // Assert
      expect(prisma.board.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { title: { contains: 'Тестовая', mode: 'insensitive' } },
        }),
      );
      expect(result.data.length).toBe(1);
    });

    it('должен корректно считать пагинацию', async () => {
      // Arrange
      (prisma.board.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.board.count as jest.Mock).mockResolvedValue(25);

      // Act
      const result = await service.findAll({ page: 2, limit: 10 });

      // Assert — 25 записей, limit 10 → 3 страницы, page 2 → есть пред. и след.
      expect(result.meta.totalPages).toBe(3);
      expect(result.meta.hasNextPage).toBe(true);
      expect(result.meta.hasPrevPage).toBe(true);
    });

    it('должен вернуть пустой массив если досок нет', async () => {
      // Arrange
      (prisma.board.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.board.count as jest.Mock).mockResolvedValue(0);

      // Act
      const result = await service.findAll({});

      // Assert
      expect(result.data).toEqual([]);
      expect(result.meta.total).toBe(0);
    });
  });

  // ─────────────────────────────────────────────
  // findOne()
  // ─────────────────────────────────────────────
  describe('findOne()', () => {
    it('должен вернуть доску по id', async () => {
      // Arrange
      const mockBoard = { id: 1, title: 'Доска', createdAt: new Date() };
      (prisma.board.findUnique as jest.Mock).mockResolvedValue(mockBoard);

      // Act
      const result = await service.findOne(1);

      // Assert
      expect(prisma.board.findUnique).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result).toEqual(mockBoard);
    });

    it('должен вернуть null если доска не найдена', async () => {
      // Arrange
      (prisma.board.findUnique as jest.Mock).mockResolvedValue(null);

      // Act
      const result = await service.findOne(999);

      // Assert
      expect(result).toBeNull();
    });
  });

  // ─────────────────────────────────────────────
  // update()
  // ─────────────────────────────────────────────
  describe('update()', () => {
    it('должен обновить доску', async () => {
      // Arrange
      const dto = { title: 'Обновлённая доска' };
      const mockBoard = { id: 1, title: 'Обновлённая доска', createdAt: new Date() };
      (prisma.board.update as jest.Mock).mockResolvedValue(mockBoard);

      // Act
      const result = await service.update(1, dto);

      // Assert
      expect(prisma.board.update).toHaveBeenCalledWith({
        where: { id: 1 },
        data: dto,
      });
      expect(result.title).toBe('Обновлённая доска');
    });
  });

  // ─────────────────────────────────────────────
  // remove()
  // ─────────────────────────────────────────────
  describe('remove()', () => {
    it('должен удалить доску', async () => {
      // Arrange
      const mockBoard = { id: 1, title: 'Доска', createdAt: new Date() };
      (prisma.board.delete as jest.Mock).mockResolvedValue(mockBoard);

      // Act
      const result = await service.remove(1);

      // Assert
      expect(prisma.board.delete).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result.id).toBe(1);
    });
  });
});