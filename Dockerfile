FROM node:24-slim AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ backend/
COPY --from=ui /ui/dist frontend/dist
RUN mkdir /data && chown 10001 /data
ENV RELAY_ROOMS_PATH=/data/rooms.sqlite
USER 10001
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=8s --start-period=10s --retries=3 CMD ["python","-c","from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/readyz', timeout=6).close()"]
CMD ["uvicorn","backend.main:app","--host","0.0.0.0","--port","8000"]
