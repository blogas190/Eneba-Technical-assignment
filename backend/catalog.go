package main

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
)

type customerResponse struct {
	ID       int64  `json:"customer_id"`
	Username string `json:"username"`
	Email    string `json:"email"`
}

type gameResponse struct {
	ID            int64   `json:"id"`
	Title         string  `json:"title"`
	Slug          string  `json:"slug"`
	Platform      string  `json:"platform"`
	Region        string  `json:"region"`
	Genre         string  `json:"genre"`
	Price         float64 `json:"price"`
	Rating        float32 `json:"rating"`
	AvailableKeys int     `json:"available_keys"`
}

type gameOfferResponse struct {
	OfferID      int64   `json:"offer_id"`
	GameID       int64   `json:"game_id"`
	SellerName   string  `json:"seller_name"`
	Platform     string  `json:"platform"`
	Region       string  `json:"region"`
	Price        float64 `json:"price"`
	SellerRating float32 `json:"seller_rating"`
	Delivery     string  `json:"delivery"`
}

func customersHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}

		rows, err := database.Query(request.Context(), `
			SELECT customer_id, username, email
			FROM customer_info
			ORDER BY customer_id
		`)
		if err != nil {
			http.Error(writer, "could not load customers", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		customers := make([]customerResponse, 0)
		for rows.Next() {
			var customer customerResponse
			if err := rows.Scan(&customer.ID, &customer.Username, &customer.Email); err != nil {
				http.Error(writer, "could not read customers", http.StatusInternalServerError)
				return
			}
			customers = append(customers, customer)
		}
		if err := rows.Err(); err != nil {
			http.Error(writer, "could not read customers", http.StatusInternalServerError)
			return
		}

		writeJSON(writer, customers)
	}
}

func gamesHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}

		rows, err := database.Query(request.Context(), `
			SELECT g.game_id, g.game_name, g.game_platform, g.region, g.genre, g.rating,
			       COALESCE(MIN(o.price), g.price), g.game_key, COUNT(o.offer_id)
			FROM game_info g
			LEFT JOIN game_offers o ON o.game_id = g.game_id
			GROUP BY g.game_id, g.game_name, g.game_platform, g.region, g.genre, g.rating, g.price, g.game_key
			ORDER BY g.game_id
		`)
		if err != nil {
			http.Error(writer, "could not load games", http.StatusInternalServerError)
			return
		}
		defer rows.Close()

		games := make([]gameResponse, 0)
		for rows.Next() {
			var game gameResponse
			var gameKey string
			var offerCount int
			if err := rows.Scan(&game.ID, &game.Title, &game.Platform, &game.Region, &game.Genre,
				&game.Rating, &game.Price, &gameKey, &offerCount); err != nil {
				http.Error(writer, "could not read games", http.StatusInternalServerError)
				return
			}
			game.AvailableKeys = offerCount
			if game.AvailableKeys == 0 && gameKey != "" {
				game.AvailableKeys = 1
			}
			games = append(games, game)
		}
		if err := rows.Err(); err != nil {
			http.Error(writer, "could not read games", http.StatusInternalServerError)
			return
		}

		writeJSON(writer, games)
	}
}

func gameOffersHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		var gameID int64
		if _, err := fmt.Sscanf(request.PathValue("id"), "%d", &gameID); err != nil || gameID == 0 {
			http.Error(writer, "invalid game id", http.StatusBadRequest)
			return
		}
		rows, err := database.Query(request.Context(), `
			SELECT offer_id, game_id, seller_name, game_platform, region, price, seller_rating, delivery
			FROM game_offers WHERE game_id = $1 ORDER BY price, seller_rating DESC`, gameID)
		if err != nil {
			http.Error(writer, "could not load game offers", http.StatusInternalServerError)
			return
		}
		defer rows.Close()
		offers := make([]gameOfferResponse, 0)
		for rows.Next() {
			var offer gameOfferResponse
			if err := rows.Scan(&offer.OfferID, &offer.GameID, &offer.SellerName, &offer.Platform, &offer.Region, &offer.Price, &offer.SellerRating, &offer.Delivery); err != nil {
				http.Error(writer, "could not read game offers", http.StatusInternalServerError)
				return
			}
			offers = append(offers, offer)
		}
		if err := rows.Err(); err != nil {
			http.Error(writer, "could not read game offers", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, offers)
	}
}

func databaseUnavailable(writer http.ResponseWriter) {
	http.Error(writer, "database is not configured", http.StatusServiceUnavailable)
}

func writeJSON(writer http.ResponseWriter, value any) {
	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(value)
}
