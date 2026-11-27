1. create backend folder
2. npm init -y
3. npm i dotenv cors express pg zod
4. npm i -D @types/cors @types/express @types/node tsx typescript
5. add some changes in package.json like add module instead of commonjs add start build scripts
6. create docker file - 
services:
  postgres:
    image: postgres:16-alpine
    container_name: agentic-calendar-app
    restart: unless-stopped
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: agentic_calendar_app_db
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

volumes:
  postgres_data:

7. create server check if it is running
8. create pool in db Instead of creating a new database connection every time your application needs PostgreSQL, Pool maintains a set of reusable connections.
9. connecting descope for login and agentic flow
10. 