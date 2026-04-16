FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY index.js ./
COPY schema.sql ./

EXPOSE 3000

CMD ["npm", "start"]
