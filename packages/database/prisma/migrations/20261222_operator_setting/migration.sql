-- Settings chosen on the site. An absent row means the value from the environment or the default.
CREATE TABLE "OperatorSetting" (
  "key" VARCHAR(64) NOT NULL,
  "value" VARCHAR(64) NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "OperatorSetting_pkey" PRIMARY KEY ("key")
);
