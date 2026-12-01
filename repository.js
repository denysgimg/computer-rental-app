/*
 * Шар доступу до даних: патерн «Репозиторій» (Repository).
 *
 * Сторінки не знають адрес і методів HTTP — вони викликають предметні операції:
 * getComputers(), createBooking(...), updateBookingStatus(...) тощо.
 * Уся робота з fetch зосереджена в одній функції request().
 *
 * Тут же — правила допустимих переходів статусу бронювання.
 */
(function (root) {
  // Допустимі переходи: бронювання → видача → повернення; скасувати можна лише бронювання.
  const BOOKING_TRANSITIONS = {
    booked: ["rented", "cancelled"],
    rented: ["returned"],
    returned: [],
  };

  function canTransition(from, to) {
    return (BOOKING_TRANSITIONS[from] || []).includes(to);
  }

  // Статус комп'ютера виводиться з його бронювань: видано > заброньовано > вільний.
  function computerStatusFor(bookings) {
    if (bookings.some((b) => b.status === "rented")) {
      return "rented";
    }
    if (bookings.some((b) => b.status === "booked")) {
      return "booked";
    }
    return "available";
  }

  function createRentalRepository(baseUrl, fetchImpl) {
    const doFetch = fetchImpl || ((...args) => fetch(...args));

    // Єдине місце, де виконується HTTP-запит і перевіряється відповідь.
    async function request(path, method, body) {
      let response;
      try {
        response = await doFetch(baseUrl + path, {
          method: method || "GET",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (error) {
        throw new Error("Сервер недоступний. Запустіть JSON Server командою npm start.");
      }
      if (!response.ok) {
        throw new Error("Помилка сервера: " + response.status);
      }
      if (method === "DELETE") {
        return null;
      }
      return response.json();
    }

    const repo = {
      // --- Комп'ютери ---
      getComputers: () => request("/computers"),
      createComputer: (data) => request("/computers", "POST", data),
      updateComputer: (id, data) => request(`/computers/${id}`, "PATCH", data),
      deleteComputer: (id) => request(`/computers/${id}`, "DELETE"),

      // --- Клієнти ---
      getClients: () => request("/clients"),
      createClient: (data) => request("/clients", "POST", data),
      updateClient: (id, data) => request(`/clients/${id}`, "PATCH", data),
      deleteClient: (id) => request(`/clients/${id}`, "DELETE"),

      // --- Бронювання ---
      getBookings: () => request("/bookings"),
      createBooking: (data) => request("/bookings", "POST", data),

      async updateBookingStatus(booking, newStatus) {
        if (!canTransition(booking.status, newStatus)) {
          throw new Error(`Перехід зі статусу «${booking.status}» у «${newStatus}» неможливий.`);
        }
        const updated = await request(`/bookings/${booking.id}`, "PATCH", { status: newStatus });
        await repo.syncComputerStatus(booking.computerId);
        return updated;
      },

      async cancelBooking(booking) {
        if (!canTransition(booking.status, "cancelled")) {
          throw new Error("Скасувати можна лише бронювання, яке ще не видане.");
        }
        await request(`/bookings/${booking.id}`, "DELETE");
        await repo.syncComputerStatus(booking.computerId);
      },

      // Перераховує й зберігає статус комп'ютера за його бронюваннями.
      async syncComputerStatus(computerId) {
        const all = await repo.getBookings();
        const status = computerStatusFor(all.filter((b) => b.computerId === computerId));
        await repo.updateComputer(computerId, { status: status });
        return status;
      },

      // Створює бронювання й одразу оновлює статус комп'ютера.
      async createBookingAndSync(data) {
        const created = await repo.createBooking(data);
        await repo.syncComputerStatus(data.computerId);
        return created;
      },
    };
    return repo;
  }

  const api = {
    createRentalRepository: createRentalRepository,
    BOOKING_TRANSITIONS: BOOKING_TRANSITIONS,
    canTransition: canTransition,
    computerStatusFor: computerStatusFor,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.Rental = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
