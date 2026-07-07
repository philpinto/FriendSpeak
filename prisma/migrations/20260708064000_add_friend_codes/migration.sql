CREATE SEQUENCE "User_friendCode_seq";

ALTER TABLE "User" ADD COLUMN "friendCode" INTEGER;

WITH ordered_users AS (
  SELECT
    "id",
    row_number() OVER (
      ORDER BY
        CASE
          WHEN lower("username") = 'torqued' OR lower(coalesce("displayName", '')) = 'torqued' THEN 0
          ELSE 1
        END,
        "createdAt",
        "id"
    )::integer AS "code"
  FROM "User"
)
UPDATE "User"
SET "friendCode" = ordered_users."code"
FROM ordered_users
WHERE "User"."id" = ordered_users."id";

SELECT setval('"User_friendCode_seq"', coalesce((SELECT max("friendCode") FROM "User"), 0) + 1, false);

ALTER TABLE "User" ALTER COLUMN "friendCode" SET NOT NULL;
ALTER TABLE "User" ALTER COLUMN "friendCode" SET DEFAULT nextval('"User_friendCode_seq"');
ALTER SEQUENCE "User_friendCode_seq" OWNED BY "User"."friendCode";

CREATE UNIQUE INDEX "User_friendCode_key" ON "User"("friendCode");
