// Модульні тести патернів: node tests/unit.test.js (або npm test). Браузер і сервер не потрібні.
const assert = require("node:assert");
const Pricing = require("../pricing.js");
const Rental = require("../repository.js");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log("  ok   " + name);
  } catch (error) {
    failed++;
    console.log("  FAIL " + name + "\n       " + error.message);
  }
}

// Фальшивий fetch: записує запити й повертає заздалегідь підготовлені відповіді.
function fakeFetch(responses) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, method: (options && options.method) || "GET", body: options && options.body });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { ok: next.status < 400, status: next.status, json: async () => next.body };
  };
  impl.calls = calls;
  return impl;
}

(async () => {
  console.log("Strategy (pricing.js)");
  const calc = new Pricing.PriceCalculator();
  await test("1 доба: без знижки, сума = ціна", () => {
    const r = calc.calculate(700, 1);
    assert.deepStrictEqual([r.percent, r.total], [0, 700]);
  });
  await test("2 доби: без знижки (межа перед 3)", () => assert.strictEqual(calc.calculate(700, 2).percent, 0));
  await test("3 доби: знижка 15%, сума 1785", () => {
    const r = calc.calculate(700, 3);
    assert.deepStrictEqual([r.percent, r.total], [15, 1785]);
  });
  await test("6 діб: ще 15% (межа перед 7)", () => assert.strictEqual(calc.calculate(600, 6).percent, 15));
  await test("7 діб: знижка 25%, сума 3150", () => {
    const r = calc.calculate(600, 7);
    assert.deepStrictEqual([r.percent, r.total], [25, 3150]);
  });
  await test("30 діб: найбільша знижка 25%", () => assert.strictEqual(calc.calculate(1000, 30).total, 22500));
  await test("округлення до гривні: 333·3·0,85 = 849,15 → 849", () => assert.strictEqual(calc.calculate(333, 3).total, 849));
  await test("[негативний] 0 діб — помилка", () => assert.throws(() => calc.calculate(700, 0), /додатними/));
  await test("[негативний] ціна 0 — помилка", () => assert.throws(() => calc.calculate(0, 3), /додатними/));
  await test("нову стратегію додано без змін у калькуляторі", () => {
    const vip = Pricing.createStrategy("VIP", 40, 30);
    const custom = new Pricing.PriceCalculator([vip, ...Pricing.DEFAULT_STRATEGIES]);
    assert.strictEqual(custom.calculate(1000, 30).total, 18000);
    assert.strictEqual(custom.calculate(1000, 3).total, 2550);
  });

  console.log("Repository (repository.js)");
  const BASE = "http://test";
  await test("getComputers: GET /computers повертає масив", async () => {
    const f = fakeFetch([{ status: 200, body: [{ id: "1" }] }]);
    const list = await Rental.createRentalRepository(BASE, f).getComputers();
    assert.strictEqual(list.length, 1);
    assert.deepStrictEqual([f.calls[0].url, f.calls[0].method], [BASE + "/computers", "GET"]);
  });
  await test("порожня колекція: повертає [] без помилки", async () => {
    const f = fakeFetch([{ status: 200, body: [] }]);
    assert.deepStrictEqual(await Rental.createRentalRepository(BASE, f).getBookings(), []);
  });
  await test("createBooking: POST із тілом JSON", async () => {
    const f = fakeFetch([{ status: 201, body: { id: "9" } }]);
    const created = await Rental.createRentalRepository(BASE, f).createBooking({ computerId: "1" });
    assert.strictEqual(created.id, "9");
    assert.strictEqual(f.calls[0].method, "POST");
    assert.strictEqual(f.calls[0].body, '{"computerId":"1"}');
  });
  await test("booked → rented: PATCH бронювання, потім оновлення статусу комп'ютера", async () => {
    const f = fakeFetch([
      { status: 200, body: {} },
      { status: 200, body: [{ id: "5", computerId: "1", status: "rented" }] },
      { status: 200, body: {} },
    ]);
    await Rental.createRentalRepository(BASE, f).updateBookingStatus({ id: "5", computerId: "1", status: "booked" }, "rented");
    assert.deepStrictEqual(f.calls.map((c) => c.method + " " + c.url.replace(BASE, "")), [
      "PATCH /bookings/5",
      "GET /bookings",
      "PATCH /computers/1",
    ]);
    assert.strictEqual(f.calls[2].body, '{"status":"rented"}');
  });
  await test("[негативний] returned → rented: помилка, жодного HTTP-запиту", async () => {
    const f = fakeFetch([]);
    await assert.rejects(
      Rental.createRentalRepository(BASE, f).updateBookingStatus({ id: "5", computerId: "1", status: "returned" }, "rented"),
      /неможливий/
    );
    assert.strictEqual(f.calls.length, 0);
  });
  await test("[негативний] booked → returned (пропуск видачі) заборонено", () => {
    assert.strictEqual(Rental.canTransition("booked", "returned"), false);
  });
  await test("[негативний] скасувати виданий комп'ютер не можна", async () => {
    const f = fakeFetch([]);
    await assert.rejects(
      Rental.createRentalRepository(BASE, f).cancelBooking({ id: "5", computerId: "1", status: "rented" }),
      /Скасувати можна лише/
    );
    assert.strictEqual(f.calls.length, 0);
  });
  await test("cancelBooking: DELETE, потім статус комп'ютера стає available", async () => {
    const f = fakeFetch([{ status: 200, body: {} }, { status: 200, body: [] }, { status: 200, body: {} }]);
    await Rental.createRentalRepository(BASE, f).cancelBooking({ id: "5", computerId: "1", status: "booked" });
    assert.strictEqual(f.calls[0].method, "DELETE");
    assert.strictEqual(f.calls[2].body, '{"status":"available"}');
  });
  await test("[негативний] відповідь 404 → «Помилка сервера: 404»", async () => {
    const f = fakeFetch([{ status: 404, body: {} }]);
    await assert.rejects(Rental.createRentalRepository(BASE, f).updateComputer("zzz", {}), /Помилка сервера: 404/);
  });
  await test("[негативний] відповідь 500 → «Помилка сервера: 500»", async () => {
    const f = fakeFetch([{ status: 500, body: {} }]);
    await assert.rejects(Rental.createRentalRepository(BASE, f).getClients(), /Помилка сервера: 500/);
  });
  await test("[негативний] сервер вимкнено → зрозуміле повідомлення", async () => {
    const f = fakeFetch([new TypeError("Failed to fetch")]);
    await assert.rejects(Rental.createRentalRepository(BASE, f).getComputers(), /Сервер недоступний/);
  });
  await test("статус комп'ютера: виданий > заброньований > вільний", () => {
    assert.strictEqual(Rental.computerStatusFor([{ status: "booked" }, { status: "rented" }]), "rented");
    assert.strictEqual(Rental.computerStatusFor([{ status: "booked" }, { status: "returned" }]), "booked");
    assert.strictEqual(Rental.computerStatusFor([{ status: "returned" }]), "available");
    assert.strictEqual(Rental.computerStatusFor([]), "available");
  });

  console.log(`\nПройдено: ${passed}, провалено: ${failed}`);
  process.exit(failed ? 1 : 0);
})();
