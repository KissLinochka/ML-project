# === СТАДИЯ 1: Сборка фронтенда (React/Vue/Node.js) ===
FROM node:18-alpine AS frontend-builder
WORKDIR /app
COPY shared/ ./shared/
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# === СТАДИЯ 2: Финальный контейнер, который объединяет всё ===
FROM python:3.11-slim
WORKDIR /app

# Устанавливаем веб-сервер Nginx внутрь Python-образа
RUN apt-get update && apt-get install -y nginx && rm -rf /var/lib/apt/lists/*

# Копируем код проекта
COPY backend/ ./backend/
COPY ml/ ./ml/
COPY models/ ./models/
COPY shared/ ./shared/

# Устанавливаем все зависимости Python бэкенда (включая uvicorn и catboost)
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Копируем собранный фронтенд в папку Nginx
COPY --from=frontend-builder /app/frontend/dist /var/www/html

# Перенастраиваем Nginx на отдачу фронта и проксирование /api к Python на порт 8000
RUN echo 'server { \
    listen 80; \
    location / { \
        root /var/www/html; \
        index index.html; \
        try_files $uri $uri/ /index.html; \
    } \
    location /api/ { \
        proxy_pass http://127.0.0.1:8000; \
        proxy_set_header Host $host; \
        proxy_set_header X-Real-IP $remote_addr; \
    } \
}' > /etc/nginx/sites-available/default && \
ln -sf /etc/nginx/sites-available/default /etc/nginx/sites-enabled/default

# Открываем единый порт наружу для Amvera
EXPOSE 80

# Запускаем одновременно бэкенд на порту 8000 и Nginx на порту 80
CMD ["sh", "-c", "python3 -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 & nginx -g 'daemon off;'"]
