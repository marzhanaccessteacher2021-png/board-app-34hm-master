import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('BoardsController (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const timestamp = Date.now();
  const userEmail = `user${timestamp}@test.com`;
  const adminEmail = `admin${timestamp}@test.com`;
  const testPassword = 'password123';
  const testName = 'TestUser';

  let userToken: string;
  let adminToken: string;
  let createdBoardId: number;
  let userId: string;
  let adminId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    app.use(cookieParser());
    await app.init();

    prisma = moduleFixture.get<PrismaService>(PrismaService);

    await prisma.task.deleteMany({
      where: {
        OR: [
          { user: { email: userEmail } },
          { user: { email: adminEmail } },
        ],
      },
    });
    await prisma.board.deleteMany({
      where: { title: { contains: 'Test' } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [userEmail, adminEmail] } },
    });

    const userRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: userEmail, password: testPassword, name: testName });
    expect(userRes.status).toBe(201);
    userToken = userRes.body.accessToken;

    const adminRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: adminEmail, password: testPassword, name: 'AdminUser' });
    expect(adminRes.status).toBe(201);

    await prisma.user.update({
      where: { email: adminEmail },
      data: { role: 'ADMIN' },
    });

    const adminLoginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password: testPassword });
    expect(adminLoginRes.status).toBe(200);
    adminToken = adminLoginRes.body.accessToken;

    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${userToken}`);
    userId = meRes.body.id;

    const adminMeRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    adminId = adminMeRes.body.id;

    const boardRes = await request(app.getHttpServer())
      .post('/boards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Test Board for Tasks' });
    expect(boardRes.status).toBe(201);
    createdBoardId = boardRes.body.id;
  });

  afterAll(async () => {
    await prisma.task.deleteMany({
      where: { OR: [{ userId }, { userId: adminId }] },
    });
    await prisma.board.deleteMany({
      where: { title: { contains: 'Test' } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [userEmail, adminEmail] } },
    });
    await app.close();
  });

  // ─── CRITERION 1 ────────────────────────────────────────────────────────────
  // FIX: проверка через information_schema — убеждаемся, что колонка role
  // физически существует в таблице users в БД, а не только в модели Prisma.
  describe('CRITERION 1: Database Migration — role column exists', () => {
    it('should have role column in users table (verified via information_schema)', async () => {
      // Arrange
      // Запрашиваем information_schema.columns напрямую через Prisma $queryRaw
      // чтобы убедиться, что миграция действительно создала колонку в БД.

      // Act
      const rows = await prisma.$queryRaw<{ column_name: string; column_default: string }[]>`
        SELECT column_name, column_default
        FROM information_schema.columns
        WHERE table_name = 'users'
          AND column_name = 'role'
      `;

      // Assert
      expect(rows.length).toBe(1);
      expect(rows[0].column_name).toBe('role');
      // Проверяем дефолтное значение — в миграции должно быть 'USER'
      expect(rows[0].column_default).toContain('USER');
    });
  });

  // ─── CRITERION 2 ────────────────────────────────────────────────────────────
  describe('CRITERION 2: Auth endpoints work without token', () => {
    it('POST /auth/register should work without token (201)', async () => {
      // Arrange
      const tempEmail = `temp${Date.now()}@test.com`;

      // Act
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: tempEmail, password: 'temp123', name: 'TempUser' });

      // Assert
      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeDefined();

      await prisma.user.delete({ where: { email: tempEmail } });
    });

    it('POST /auth/login should work without token (200)', async () => {
      // Arrange
      // userEmail/testPassword зарегистрированы в beforeAll

      // Act
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: userEmail, password: testPassword });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
    });
  });

  // ─── CRITERION 3 ────────────────────────────────────────────────────────────
  describe('CRITERION 3: GET /boards without token', () => {
    it('should return 401 when no token provided', async () => {
      // Arrange — запрос намеренно без заголовка Authorization

      // Act
      const res = await request(app.getHttpServer()).get('/boards');

      // Assert
      expect(res.status).toBe(401);
    });
  });

  // ─── CRITERION 4 ────────────────────────────────────────────────────────────
  describe('CRITERION 4: GET /boards with USER token', () => {
    it('should return 200 when USER token provided', async () => {
      // Arrange
      // userToken получен в beforeAll после регистрации обычного пользователя

      // Act
      const res = await request(app.getHttpServer())
        .get('/boards')
        .set('Authorization', `Bearer ${userToken}`);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  // ─── CRITERION 5 ────────────────────────────────────────────────────────────
  describe('CRITERION 5: POST /boards with USER token', () => {
    it('should return 403 when USER tries to create board', async () => {
      // Arrange
      // userToken — токен роли USER, создание досок разрешено только ADMIN

      // Act
      const res = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'User Board Attempt' });

      // Assert
      expect(res.status).toBe(403);
    });
  });

  // ─── CRITERION 6 ────────────────────────────────────────────────────────────
  describe('CRITERION 6: POST /boards with ADMIN token', () => {
    it('should return 201 when ADMIN creates board', async () => {
      // Arrange
      // adminToken — токен пользователя с ролью ADMIN

      // Act
      const res = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Test Admin Board' });

      // Assert
      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.title).toBe('Test Admin Board');
    });
  });

  // ─── CRITERION 7 ────────────────────────────────────────────────────────────
  // FIX: теперь один it() вместо двух.
  // FIX: передаём в body заведомо чужой userId (adminId) и доказываем,
  //      что сервер его проигнорировал — в ответе будет userId из токена (userId).
  describe('CRITERION 7: POST /tasks ignores userId in body, uses token', () => {
    it('should use userId from token even if a different userId is passed in body', async () => {
      // Arrange
      // Отправляем userId чужого пользователя (adminId) в теле запроса.
      // Запрос делается с токеном обычного user, поэтому результат должен
      // содержать userId из токена, а не переданный adminId.
      expect(userId).toBeDefined();
      expect(adminId).toBeDefined();
      expect(createdBoardId).toBeDefined();
      expect(userId).not.toBe(adminId); // убеждаемся, что id разные

      // Act
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Test Task',
          description: 'Test Description',
          boardId: createdBoardId,
          status: 'todo',
          userId: adminId, // намеренно передаём чужой userId
        });

      // Assert
      expect(res.status).toBe(201);
      // userId в ответе должен совпадать с ID из токена, а не с adminId из body
      expect(res.body.userId).toBe(userId);
      expect(res.body.userId).not.toBe(adminId);
    });
  });

  // ─── CRITERION 8 ────────────────────────────────────────────────────────────
  describe('CRITERION 8: PATCH /tasks/:id own task', () => {
    it('should return 200 when updating own task', async () => {
      // Arrange
      const taskRes = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Task to Update',
          description: 'Task description',
          boardId: createdBoardId,
          status: 'todo',
        });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.id;

      // Act
      const res = await request(app.getHttpServer())
        .patch(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'Updated Title', status: 'in_progress' });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Updated Title');
      expect(res.body.status).toBe('in_progress');
    });
  });

  // ─── CRITERION 9 ────────────────────────────────────────────────────────────
  describe('CRITERION 9: PATCH /tasks/:id foreign task (not ADMIN)', () => {
    it('should return 403 when USER updates foreign task', async () => {
      // Arrange
      const adminTaskRes = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: 'Admin Task',
          description: 'Admin task description',
          boardId: createdBoardId,
          status: 'todo',
        });
      expect(adminTaskRes.status).toBe(201);
      const foreignTaskId = adminTaskRes.body.id;

      // Act — пытаемся изменить чужую задачу от имени обычного user
      const res = await request(app.getHttpServer())
        .patch(`/tasks/${foreignTaskId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'Hacked Title' });

      // Assert
      expect(res.status).toBe(403);
    });
  });

  // ─── CRITERION 10 ───────────────────────────────────────────────────────────
  describe('CRITERION 10: DELETE /tasks/:id foreign task by ADMIN', () => {
    it('should return 200 when ADMIN deletes foreign task', async () => {
      // Arrange
      const userTaskRes = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'User Task for Admin Delete',
          description: 'User task description',
          boardId: createdBoardId,
          status: 'todo',
        });
      expect(userTaskRes.status).toBe(201);
      const userTaskId = userTaskRes.body.id;

      // Act — удаляем задачу user от имени ADMIN
      const res = await request(app.getHttpServer())
        .delete(`/tasks/${userTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      // Assert
      expect(res.status).toBe(200);
      const deletedTask = await prisma.task.findUnique({ where: { id: userTaskId } });
      expect(deletedTask).toBeNull();
    });
  });

  // ─── BONUS: Board endpoints ──────────────────────────────────────────────────
  describe('BONUS: Additional Board endpoints', () => {
    it('GET /boards/:id should return board details', async () => {
      // Arrange — createdBoardId создан в beforeAll

      // Act
      const res = await request(app.getHttpServer())
        .get(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdBoardId);
    });

    it('PATCH /boards/:id by USER should return 403', async () => {
      // Arrange — userToken роль USER, редактирование досок только для ADMIN

      // Act
      const res = await request(app.getHttpServer())
        .patch(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'Hacked Board' });

      // Assert
      expect(res.status).toBe(403);
    });

    it('PATCH /boards/:id by ADMIN should return 200', async () => {
      // Arrange — adminToken роль ADMIN

      // Act
      const res = await request(app.getHttpServer())
        .patch(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Updated Board Title' });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Updated Board Title');
    });

    it('DELETE /boards/:id by USER should return 403', async () => {
      // Arrange — userToken, удаление доски разрешено только ADMIN

      // Act
      const res = await request(app.getHttpServer())
        .delete(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`);

      // Assert
      expect(res.status).toBe(403);
    });

    it('DELETE /boards/:id by ADMIN should return 200', async () => {
      // Arrange — создаём отдельную доску специально для удаления
      const boardRes = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Board to Delete' });
      expect(boardRes.status).toBe(201);
      const boardToDeleteId = boardRes.body.id;

      // Act
      const res = await request(app.getHttpServer())
        .delete(`/boards/${boardToDeleteId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      // Assert
      expect(res.status).toBe(200);
    });
  });

  // ─── BONUS: GET /users/me ────────────────────────────────────────────────────
  // FIX: добавлена проверка наличия массива tasks в ответе.
  describe('BONUS: GET /users/me endpoint', () => {
    it('should return 401 without token', async () => {
      // Arrange — запрос без Authorization

      // Act
      const res = await request(app.getHttpServer()).get('/users/me');

      // Assert
      expect(res.status).toBe(401);
    });

    it('should return 200 and not expose password, and include tasks array', async () => {
      // Arrange
      // Создаём задачу от имени user, чтобы гарантировать непустой массив tasks
      await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Task for /users/me check',
          description: 'Bonus test task',
          boardId: createdBoardId,
          status: 'todo',
        });

      // Act
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${userToken}`);

      // Assert
      expect(res.status).toBe(200);
      // Пароль не должен возвращаться
      expect(res.body.password).toBeUndefined();
      // Поле tasks должно присутствовать и быть массивом
      expect(res.body.tasks).toBeDefined();
      expect(Array.isArray(res.body.tasks)).toBe(true);
    });
  });
});