package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type orderItemInput struct {
	GameID   int64  `json:"game_id"`
	OfferID  int64  `json:"offer_id"`
	Platform string `json:"platform"`
	Region   string `json:"region"`
}

type orderRequest struct {
	CustomerID int64            `json:"customer_id"`
	Password   string           `json:"password"`
	Items      []orderItemInput `json:"items"`
}

type orderItemResponse struct {
	OrderItemID int64   `json:"order_item_id"`
	GameID      int64   `json:"game_id"`
	Title       string  `json:"title"`
	Platform    string  `json:"platform"`
	Region      string  `json:"region"`
	Price       float64 `json:"price"`
	OfferID     int64   `json:"offer_id,omitempty"`
	SellerName  string  `json:"seller_name,omitempty"`
	Key         string  `json:"key,omitempty"`
}

type orderResponse struct {
	OrderID   int64               `json:"order_id"`
	CreatedAt time.Time           `json:"created_at"`
	Items     []orderItemResponse `json:"items"`
}

func ensureOrderTables(database *pgxpool.Pool) error {
	_, err := database.Exec(context.Background(), `
		CREATE TABLE IF NOT EXISTS game_orders (
			order_id BIGSERIAL PRIMARY KEY,
			customer_id BIGINT NOT NULL,
			total_price NUMERIC(10,2) NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		CREATE TABLE IF NOT EXISTS game_order_items (
			order_item_id BIGSERIAL PRIMARY KEY,
			order_id BIGINT NOT NULL,
			game_id BIGINT NOT NULL,
			game_name TEXT NOT NULL,
			game_key TEXT NOT NULL,
			game_platform TEXT NOT NULL,
			region TEXT NOT NULL,
			price NUMERIC(10,2) NOT NULL,
			revealed_at TIMESTAMPTZ
		);
		ALTER TABLE game_order_items ADD COLUMN IF NOT EXISTS offer_id BIGINT;
		ALTER TABLE game_order_items ADD COLUMN IF NOT EXISTS seller_name TEXT NOT NULL DEFAULT 'Marketplace';
		CREATE TABLE IF NOT EXISTS order_history (
			history_id BIGSERIAL PRIMARY KEY,
			order_id BIGINT NOT NULL,
			customer_id BIGINT NOT NULL,
			game_id BIGINT NOT NULL,
			order_item_id BIGINT NOT NULL,
			game_name TEXT NOT NULL,
			game_platform TEXT NOT NULL,
			region TEXT NOT NULL,
			price NUMERIC(10,2) NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
	`)
	return err
}

func verifyCustomer(database *pgxpool.Pool, customerID int64, password string) error {
	var storedHash string
	err := database.QueryRow(context.Background(), "SELECT password_hash FROM customer_info WHERE customer_id = $1", customerID).Scan(&storedHash)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && storedHash != hashPassword(password) {
		return errors.New("identity verification failed")
	}
	return err
}

func customerExists(database *pgxpool.Pool, customerID int64) bool {
	var exists bool
	if err := database.QueryRow(context.Background(), "SELECT EXISTS (SELECT 1 FROM customer_info WHERE customer_id = $1)", customerID).Scan(&exists); err != nil {
		return false
	}
	return exists
}

func createOrderHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input orderRequest
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil || input.CustomerID == 0 || len(input.Items) == 0 {
			http.Error(writer, "customer and cart items are required", http.StatusBadRequest)
			return
		}
		if !customerExists(database, input.CustomerID) {
			http.Error(writer, "customer account was not found", http.StatusUnauthorized)
			return
		}
		if err := ensureOrderTables(database); err != nil {
			http.Error(writer, "could not prepare order storage", http.StatusInternalServerError)
			return
		}
		tx, err := database.Begin(request.Context())
		if err != nil {
			http.Error(writer, "could not start order", http.StatusInternalServerError)
			return
		}
		defer tx.Rollback(request.Context())
		order := orderResponse{Items: make([]orderItemResponse, 0, len(input.Items))}
		var total float64
		for _, item := range input.Items {
			var game orderItemResponse
			if err := tx.QueryRow(request.Context(), `SELECT game_id, game_name, game_key, game_platform, region, price FROM game_info WHERE game_id = $1`, item.GameID).Scan(&game.GameID, &game.Title, &game.Key, &game.Platform, &game.Region, &game.Price); err != nil {
				http.Error(writer, "game is no longer available", http.StatusBadRequest)
				return
			}
			if item.OfferID > 0 {
				if err := tx.QueryRow(request.Context(), `SELECT offer_id, seller_name, game_key, game_platform, region, price FROM game_offers WHERE offer_id = $1 AND game_id = $2`, item.OfferID, item.GameID).Scan(&game.OfferID, &game.SellerName, &game.Key, &game.Platform, &game.Region, &game.Price); err != nil {
					http.Error(writer, "seller offer is no longer available", http.StatusBadRequest)
					return
				}
			}
			if !strings.EqualFold(game.Platform, item.Platform) || !strings.EqualFold(game.Region, item.Region) {
				http.Error(writer, "the selected platform or region does not match the game", http.StatusBadRequest)
				return
			}
			total += game.Price
			game.Key = ""
			order.Items = append(order.Items, game)
		}
		if err := tx.QueryRow(request.Context(), "INSERT INTO game_orders (customer_id, total_price) VALUES ($1, $2) RETURNING order_id, created_at", input.CustomerID, total).Scan(&order.OrderID, &order.CreatedAt); err != nil {
			http.Error(writer, "could not save order", http.StatusInternalServerError)
			return
		}
		for index, item := range order.Items {
			var key string
			if order.Items[index].OfferID > 0 {
				if err := tx.QueryRow(request.Context(), "SELECT game_key FROM game_offers WHERE offer_id = $1", order.Items[index].OfferID).Scan(&key); err != nil {
					http.Error(writer, "could not save order item", http.StatusInternalServerError)
					return
				}
			} else if err := tx.QueryRow(request.Context(), "SELECT game_key FROM game_info WHERE game_id = $1", item.GameID).Scan(&key); err != nil {
				http.Error(writer, "could not save order item", http.StatusInternalServerError)
				return
			}
			if err := tx.QueryRow(request.Context(), `INSERT INTO game_order_items (order_id, game_id, game_name, game_key, game_platform, region, price, offer_id, seller_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING order_item_id`, order.OrderID, item.GameID, item.Title, key, order.Items[index].Platform, order.Items[index].Region, order.Items[index].Price, order.Items[index].OfferID, order.Items[index].SellerName).Scan(&order.Items[index].OrderItemID); err != nil {
				http.Error(writer, "could not save order item", http.StatusInternalServerError)
				return
			}
			if _, err := tx.Exec(request.Context(), `INSERT INTO order_history (order_id, customer_id, game_id, order_item_id, game_name, game_platform, region, price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, order.OrderID, input.CustomerID, item.GameID, order.Items[index].OrderItemID, item.Title, item.Platform, item.Region, item.Price); err != nil {
				http.Error(writer, "could not save order history", http.StatusInternalServerError)
				return
			}
		}
		if err := tx.Commit(request.Context()); err != nil {
			http.Error(writer, "could not complete order", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, order)
	}
}

func orderHistoryHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input orderRequest
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
			http.Error(writer, "invalid request", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.Password); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		if err := ensureOrderTables(database); err != nil {
			http.Error(writer, "could not prepare order storage", http.StatusInternalServerError)
			return
		}
		rows, err := database.Query(request.Context(), `SELECT h.order_id, h.created_at, h.order_item_id, h.game_id, h.game_name, h.game_platform, h.region, h.price FROM order_history h WHERE h.customer_id = $1 ORDER BY h.created_at DESC, h.order_item_id`, input.CustomerID)
		if err != nil {
			http.Error(writer, "could not load order history", http.StatusInternalServerError)
			return
		}
		defer rows.Close()
		orders := make(map[int64]*orderResponse)
		orderList := make([]*orderResponse, 0)
		for rows.Next() {
			var orderID, itemID, gameID int64
			var created time.Time
			var item orderItemResponse
			if err := rows.Scan(&orderID, &created, &itemID, &gameID, &item.Title, &item.Platform, &item.Region, &item.Price); err != nil {
				http.Error(writer, "could not read order history", http.StatusInternalServerError)
				return
			}
			order := orders[orderID]
			if order == nil {
				order = &orderResponse{OrderID: orderID, CreatedAt: created, Items: []orderItemResponse{}}
				orders[orderID] = order
				orderList = append(orderList, order)
			}
			item.OrderItemID = itemID
			item.GameID = gameID
			order.Items = append(order.Items, item)
		}
		writeJSON(writer, orderList)
	}
}

func revealKeyHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var input struct {
			CustomerID  int64  `json:"customer_id"`
			Password    string `json:"password"`
			OrderItemID int64  `json:"order_item_id"`
			Platform    string `json:"platform"`
			Region      string `json:"region"`
		}
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
			http.Error(writer, "invalid request", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.Password); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		var key string
		var platform, region string
		err := database.QueryRow(request.Context(), `SELECT i.game_key, i.game_platform, i.region FROM game_order_items i JOIN game_orders o ON o.order_id = i.order_id WHERE i.order_item_id = $1 AND o.customer_id = $2`, input.OrderItemID, input.CustomerID).Scan(&key, &platform, &region)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(writer, "order item not found", http.StatusNotFound)
			return
		}
		if err != nil {
			http.Error(writer, "could not load game key", http.StatusInternalServerError)
			return
		}
		if !strings.EqualFold(platform, input.Platform) || !strings.EqualFold(region, input.Region) {
			http.Error(writer, "confirm the original platform and region before revealing the key", http.StatusBadRequest)
			return
		}
		writeJSON(writer, map[string]string{"key": key})
	}
}
