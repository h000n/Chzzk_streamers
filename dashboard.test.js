const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = new vm.Script(readFileSync(join(__dirname, "dashboard.js"), "utf8") + "\nstate;");

// 브라우저와 DataTables만 대신하고 실제 CSV 버튼이 생성한 Blob을 검사한다.
async function downloadCsv(columns, rows) {
  let blob;
  const button = {};
  const state = script.runInNewContext({
    Blob,
    URL: { createObjectURL(value) { blob = value; return "blob:test"; } },
    setTimeout() {},
    fetch: () => new Promise(() => {}), // init()의 데이터 로딩은 대기 상태로 둔다.
    document: {
      documentElement: { classList: { contains: () => false } },
      getElementById: (id) => id === "btnCsv" ? button : { addEventListener() {} },
      addEventListener() {},
      createElement: () => ({ click() {}, remove() {} }),
      body: { appendChild() {} },
    },
  });
  state.columns = columns;
  state.table = {
    rows(options) {
      assert.deepEqual({ ...options }, { search: "applied", order: "applied" });
      return { data: () => ({ toArray: () => rows }) };
    },
  };
  button.onclick();
  // Blob.text()는 UTF-8 BOM을 제거하므로 원본 바이트에서 읽는다.
  return Buffer.from(await blob.arrayBuffer()).toString("utf8");
}

test("한글, URL, 공백, 기호, 숫자와 빈 셀을 보존한다", async () => {
  const columns = ["이름", "URL", "수", "등급"];
  const rows = [
    ["  가-나  ", "https://chzzk.naver.com/a?x=1+2", 0, null],
    ["a@b", "A+B=C", -42.5, undefined],
    ["'=1", "0012", 1234, ""],
  ];
  assert.equal(await downloadCsv(columns, rows),
    "\uFEFF이름,URL,수,등급\r\n  가-나  ,https://chzzk.naver.com/a?x=1+2,0," +
    "\r\na@b,A+B=C,-42.5,\r\n'=1,0012,1234,");
});

test("쉼표, 큰따옴표, 줄바꿈을 셀 안에 유지한다", async () => {
  assert.equal(await downloadCsv(["이름", "소개"], [['가",=1', "첫 줄\r\n둘째 줄"]]),
    '\uFEFF이름,소개\r\n"가"",=1","첫 줄\r\n둘째 줄"');
});

for (const sign of ["=", "+", "-", "@", "＝", "＋", "－", "＠"]) {
  test(sign + " 기호로 시작하는 헤더와 문자열을 보호한다", async () => {
    const value = sign + "12";
    assert.equal(await downloadCsv([value], [[value]]), "\uFEFF'" + value + "\r\n'" + value);
  });
}

test("공백, 제어 문자, 보이지 않는 문자 뒤의 수식을 원문 손실 없이 보호한다", async () => {
  const values = ["  =1", "\t+2", "\u0000-3", "\uFEFF\u200B@A1", " \t －4"];
  assert.equal(await downloadCsv(["값"], values.map(v => [v])),
    "\uFEFF값\r\n'  =1\r\n'\t+2\r\n'\u0000-3\r\n'\uFEFF\u200B@A1\r\n' \t －4");
});

test("탭과 개행으로 시작하는 셀을 보호하고 CSV 인용 규칙을 적용한다", async () => {
  assert.equal(await downloadCsv(["값"], [["\t문자"], ["\r=1"], ["\n-2"], [' =IF(1,"가","나")']]),
    "\uFEFF값\r\n'\t문자\r\n\"'\r=1\"\r\n\"'\n-2\"\r\n\"' =IF(1,\"\"가\"\",\"\"나\"\")\"");
});
