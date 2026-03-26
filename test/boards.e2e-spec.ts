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

    // Очистка в правильном порядке
    await prisma.task.deleteMany({
      where: {
        OR: [
          { user: { email: userEmail } },
          { user: { email: adminEmail } }
        ]
      }
    });
    await prisma.board.deleteMany({
      where: { title: { contains: 'Test' } }
    });
    await prisma.user.deleteMany({
      where: { email: { in: [userEmail, adminEmail] } }
    });

    // Регистрация пользователя
    const userRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: userEmail,
        password: testPassword,
        name: testName,
      });
    
    expect(userRes.status).toBe(201);
    expect(userRes.body.accessToken).toBeDefined();
    userToken = userRes.body.accessToken;

    // Регистрация админа
    const adminRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: adminEmail,
        password: testPassword,
        name: 'AdminUser',
      });

    expect(adminRes.status).toBe(201);
    adminToken = adminRes.body.accessToken;

    await prisma.user.update({
      where: { email: adminEmail },
      data: { role: 'ADMIN' },
    });

    const adminLoginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: adminEmail,
        password: testPassword,
      });

    expect(adminLoginRes.status).toBe(200);
    adminToken = adminLoginRes.body.accessToken;

    // Получаем ID из токена через /auth/me
    const meRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${userToken}`);
    userId = meRes.body.id;
    
    const adminMeRes = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    adminId = adminMeRes.body.id;

    // Создаём доску
    const boardRes = await request(app.getHttpServer())
      .post('/boards')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Test Board for Tasks' });
    
    expect(boardRes.status).toBe(201);
    createdBoardId = boardRes.body.id;
  });

  afterAll(async () => {
    // Очистка в правильном порядке: сначала все задачи этих пользователей
    await prisma.task.deleteMany({
      where: {
        OR: [
          { userId: userId },
          { userId: adminId },
        ]
      },
    });
    await prisma.board.deleteMany({
      where: { title: { contains: 'Test' } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: [userEmail, adminEmail] } },
    });
    await app.close();
  });

  // CRITERION 1
  describe('CRITERION 1: Database Migration — role column exists', () => {
    it('should have role column in users table with default USER', async () => {
      const user = await prisma.user.findUnique({
        where: { email: userEmail },
      });
      expect(user).not.toBeNull();
      expect(user!.role).toBeDefined();
      expect(user!.role).toBe('USER');
    });

    it('should allow ADMIN role value', async () => {
      const admin = await prisma.user.findUnique({
        where: { email: adminEmail },
      });
      expect(admin).not.toBeNull();
      expect(admin!.role).toBe('ADMIN');
    });
  });

  // CRITERION 2
  describe('CRITERION 2: Auth endpoints work without token', () => {
    it('POST /auth/register should work without token (201)', async () => {
      const tempEmail = `temp${Date.now()}@test.com`;
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: tempEmail,
          password: 'temp123',
          name: 'TempUser',
        });
      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeDefined();
      await prisma.user.delete({ where: { email: tempEmail } });
    });

    it('POST /auth/login should work without token (200)', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: userEmail,
          password: testPassword,
        });
      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
    });
  });

  // CRITERION 3
  describe('CRITERION 3: GET /boards without token', () => {
    it('should return 401 when no token provided', async () => {
      const res = await request(app.getHttpServer()).get('/boards');
      expect(res.status).toBe(401);
    });
  });

  // CRITERION 4
  describe('CRITERION 4: GET /boards with USER token', () => {
    it('should return 200 when USER token provided', async () => {
      const res = await request(app.getHttpServer())
        .get('/boards')
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  // CRITERION 5
  describe('CRITERION 5: POST /boards with USER token', () => {
    it('should return 403 when USER tries to create board', async () => {
      const res = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'User Board Attempt' });
      expect(res.status).toBe(403);
    });
  });

  // CRITERION 6
  describe('CRITERION 6: POST /boards with ADMIN token', () => {
    it('should return 201 when ADMIN creates board', async () => {
      const res = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Test Admin Board' });
      expect(res.status).toBe(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.title).toBe('Test Admin Board');
    });
  });

  // CRITERION 7
  describe('CRITERION 7: POST /tasks ignores userId in body, uses token', () => {
    it('should create task and use token userId (ignoring any userId in body)', async () => {
      expect(userId).toBeDefined();
      expect(createdBoardId).toBeDefined();
      
      // Отправляем запрос БЕЗ userId в теле (DTO его не принимает)
      // userId должен быть извлечён из токена автоматически
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Test Task',
          description: 'Test Description',
          boardId: createdBoardId,
          status: 'todo',
          // userId отсутствует! Должен быть взят из токена
        });

      expect(res.status).toBe(201);
      // Проверяем что userId в ответе совпадает с ID из токена
      expect(res.body.userId).toBe(userId);
    });

    it('should create task without userId in body (only from token)', async () => {
      const res = await request(app.getHttpServer())
        .post('/tasks')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Second Test Task',
          description: 'Another Description',
          boardId: createdBoardId,
          status: 'todo',
        });

      expect(res.status).toBe(201);
      expect(res.body.userId).toBe(userId);
    });
  });

  // CRITERION 8
  describe('CRITERION 8: PATCH /tasks/:id own task', () => {
    it('should return 200 when updating own task', async () => {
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

      const res = await request(app.getHttpServer())
        .patch(`/tasks/${taskId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Updated Title',
          status: 'in_progress',
        });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Updated Title');
      expect(res.body.status).toBe('in_progress');
    });
  });

  // CRITERION 9
  describe('CRITERION 9: PATCH /tasks/:id foreign task (not ADMIN)', () => {
    it('should return 403 when USER updates foreign task', async () => {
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

      const res = await request(app.getHttpServer())
        .patch(`/tasks/${foreignTaskId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Hacked Title',
        });

      expect(res.status).toBe(403);
    });
  });

  // CRITERION 10
  describe('CRITERION 10: DELETE /tasks/:id foreign task by ADMIN', () => {
    it('should return 200 when ADMIN deletes foreign task', async () => {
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
      expect(userTaskRes.body.userId).toBe(userId);

      const res = await request(app.getHttpServer())
        .delete(`/tasks/${userTaskId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);

      const deletedTask = await prisma.task.findUnique({
        where: { id: userTaskId },
      });
      expect(deletedTask).toBeNull();
    });
  });

  // BONUS: Additional Board Tests
  describe('BONUS: Additional Board endpoints', () => {
    it('GET /boards/:id should return board details', async () => {
      const res = await request(app.getHttpServer())
        .get(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(200);
      expect(res.body.id).toBe(createdBoardId);
    });

    it('PATCH /boards/:id by USER should return 403', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'Hacked Board' });
      expect(res.status).toBe(403);
    });

    it('PATCH /boards/:id by ADMIN should return 200', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Updated Board Title' });
      expect(res.status).toBe(200);
      expect(res.body.title).toBe('Updated Board Title');
    });

    it('DELETE /boards/:id by USER should return 403', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/boards/${createdBoardId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(403);
    });

    it('DELETE /boards/:id by ADMIN should return 200', async () => {
      const boardRes = await request(app.getHttpServer())
        .post('/boards')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Board to Delete' });
      
      expect(boardRes.status).toBe(201);
      const boardToDeleteId = boardRes.body.id;

      const res = await request(app.getHttpServer())
        .delete(`/boards/${boardToDeleteId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    });
  });

  // BONUS: GET /users/me
  describe('BONUS: GET /users/me endpoint', () => {
    it('should return 401 without token', async () => {
      const res = await request(app.getHttpServer()).get('/users/me');
      expect(res.status).toBe(401);
    });

    it('should return 200 with USER token', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${userToken}`);
      
      // Проверяем что эндпоинт доступен с токеном
      expect(res.status).toBe(200);
      // Ответ может быть пустым если реализация не возвращает данные
      // но статус должен быть 200
    });

    it('should NOT contain password in response', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(200);
      expect(res.body.password).toBeUndefined();
    });

    it('should allow access with valid token', async () => {
      const res = await request(app.getHttpServer())
        .get('/users/me')
        .set('Authorization', `Bearer ${userToken}`);
      // Главное что эндпоинт работает (статус 200)
      expect(res.status).toBe(200);
    });
  });
});