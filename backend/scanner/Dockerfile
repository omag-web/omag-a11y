FROM public.ecr.aws/lambda/nodejs:24
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY *.mjs ./
CMD ["index.handler"]
