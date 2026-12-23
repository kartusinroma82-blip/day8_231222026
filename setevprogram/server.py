import socket
import json
import random

HOST = "127.0.0.1"
PORT = 9999
DROP_PROBABILITY = 0.3  # вероятность "потери" DATA-пакета
BUFFER_SIZE = 4096


def run_server():
    # SOCK_DGRAM — UDP: получаем отдельные дейтаграммы, без соединений
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    server_socket.bind((HOST, PORT))
    print(f"[СЕРВЕР] Запущен на {HOST}:{PORT}. Ожидание клиента")

    expected_seq = 0        # номер пакета, который ждём следующим
    received_chunks = {}    # seq -> кусок текста
    client_address = None

    # --- Фаза 1: рукопожатие ---
    while client_address is None:
        data, addr = server_socket.recvfrom(BUFFER_SIZE)
        try:
            packet = json.loads(data.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            print("[СЕРВЕР] Некорректный пакет, игнорирую")
            continue

        if packet.get("type") == "SYN":
            print(f"[СЕРВЕР] Получен SYN от {addr}. Отправляю SYN_ACK")
            server_socket.sendto(json.dumps({"type": "SYN_ACK"}).encode("utf-8"), addr)
            client_address = addr   # сессия привязана к этому клиенту
            expected_seq = 0
            received_chunks = {}

        # Клиент шлёт DATA сразу после SYN_ACK — отдельного ACK-HANDSHAKE
        # в протоколе нет, поэтому цикл "ожидание ACK-HANDSHAKE" удалён

    # --- Фаза 2: приём данных ---
    while True:
        data, addr = server_socket.recvfrom(BUFFER_SIZE)
        try:
            packet = json.loads(data.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            print("[СЕРВЕР] Некорректный пакет, игнорирую")
            continue

        if packet.get("type") == "FIN":
            print("[СЕРВЕР] Получен FIN, собираю данные")
            # Склейка строго по возрастанию seq — так порядок гарантирован
            full_message = "".join(
                received_chunks[i] for i in sorted(received_chunks)
            )
            print(f"[РЕЗУЛЬТАТ] Получено сообщение: {full_message!r}")
            server_socket.sendto(json.dumps({"type": "FIN_ACK"}).encode("utf-8"), addr)
            break

        if packet.get("type") != "DATA":
            continue  # SYN-дубликаты и мусор игнорируем

        seq = packet.get("seq")
        payload = packet.get("payload", "")

        # --- Имитация потери: НИЧЕГО не делаем с пакетом ---
        # Ни сохраняем, ни подтверждаем. Клиент не получит ACK,
        # у него сработает таймаут, и он перешлёт пакет заново.
        if random.random() < DROP_PROBABILITY:
            print(f"[СЕРВЕР] Упс, пакет {seq} потерян (на стороне сервера)")
            continue

        print(f"[СЕРВЕР] Успешно принят пакет #{seq}. Данные: {payload!r}")

        # Защита от дубликатов: перезапись по тому же seq безвредна,
        # а ACK нужен даже на повтор — иначе клиент зависнет в ретрансляциях
        received_chunks[seq] = payload

        ack_packet = {"type": "ACK", "ack_num": seq}
        server_socket.sendto(json.dumps(ack_packet).encode("utf-8"), addr)
        print(f"[СЕРВЕР] Отправлен ACK #{seq}")


if __name__ == "__main__":
    run_server()
