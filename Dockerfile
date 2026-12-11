# === СТАДИЯ 1: Сборка фронтенда (React/Vue/Node.js) ===
FROM node:18-alpine AS frontend-builder
WORKDIR /app

# Копируем папку shared, так как фронтенд ссылается на нее при сборке
COPY shared/ ./shared/

# Переходим в рабочую директорию фронтенда
WORKDIR /app/frontend

# Копируем файлы конфигурации фронта и устанавливаем зависимости
COPY frontend/package*.json ./
RUN npm ci

# Копируем весь исходный код фронта и собираем его в статические файлы
COPY frontend/ ./
RUN npm run build

# === СТАДИЯ 2: Подготовка Python бэкенда ===
FROM python:3.10-slim AS backend-builder
WORKDIR /app
# Копируем зависимости бэка и устанавливаем их
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Копируем код бэкенда, файлы моделей и shared (если бэку он тоже нужен)
COPY backend/ ./backend/
COPY ml/ ./ml/
COPY models/ ./models/
COPY shared/ ./shared/

# === СТАДИЯ 3: Итоговый контейнер с Nginx, который объединит всё ===
FROM nginx:alpine
# Переносим Python и установленные библиотеки из прошлых стадий
COPY --from=backend-builder /app /app
COPY --from=backend-builder /usr/local /usr/local
# Устанавливаем Python в финальный контейнер
RUN apk add --no-cache python3

# Копируем собранный фронтенд в папку Nginx
COPY --from=frontend-builder /app/frontend/dist /usr/share/nginx/html

# Настраиваем веб-сервер Nginx: он будет отдавать фронтенд, а запросы к /api перенаправлять в Python
RUN echo 'server { \
    listen 80; \
    location / { \
        root /usr/share/nginx/html; \
        index index.html; \
        try_files $uri $uri/ /index.html; \
    } \
    location /api/ { \
        proxy_pass http://127.0.0.1:8000; \
        proxy_set_header Host $host; \
        proxy_set_header X-Real-IP $remote_addr; \
    } \
}' > /etc/nginx/conf.d/default.conf

# Открываем единый порт для Amvera
EXPOSE 80

# Одновременно запускаем бэкенд на порту 8000 и Nginx на порту 80
CMD ["sh", "-c", "python3 -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 & nginx -g 'daemon off!'"]
